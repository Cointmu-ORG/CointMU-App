import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installBinary,
  installDir,
  verifyInstalledBinary,
} from "./binaryInstall";
import { NodeBinaryErrorCode } from "./nodeBinaryError";
import type { BinaryPin } from "./pins";

// The real fs, wrapped so a test can make one call fail like a Windows lock.
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, rename: vi.fn(actual.rename), rm: vi.fn(actual.rm) };
});

const run = promisify(execFile);

function lockError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: resource busy or locked`), { code });
}
const BINARY = Buffer.from("#!/bin/sh\necho fake node\n");
const MEMBER = "pkg/bin/fake-node";
const EXEC_BITS = 0o111;

let dir: string;
let binRoot: string;
let archive: string;
let pin: BinaryPin;

async function makeTarGz(): Promise<string> {
  const src = join(dir, "src");
  await mkdir(join(src, "pkg", "bin"), { recursive: true });
  await writeFile(join(src, MEMBER), BINARY);
  await writeFile(join(src, "pkg", "README"), "not the binary");
  const out = join(dir, "fake-node.tar.gz");
  await run("tar", ["-czf", out, "-C", src, "pkg"]);
  return out;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "binary-install-"));
  binRoot = join(dir, "bin");
  archive = await makeTarGz();
  pin = {
    client: "nimbus",
    version: "26.11.2",
    forks: [],
    url: "https://downloads.example/fake-node.tar.gz",
    archiveSha256: "0".repeat(64),
    archiveBytes: 1,
    binaryPath: MEMBER,
    binarySha256: createHash("sha256").update(BINARY).digest("hex"),
  };
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("installBinary", () => {
  it("installs the binary into <client>-<version> and marks it executable", async () => {
    const path = await installBinary(pin, archive, binRoot);
    expect(path).toBe(join(binRoot, "nimbus-26.11.2", "fake-node"));
    expect(installDir(pin, binRoot)).toBe(join(binRoot, "nimbus-26.11.2"));
    expect(await readFile(path)).toEqual(BINARY);
    if (process.platform !== "win32") {
      expect((await stat(path)).mode & EXEC_BITS).not.toBe(0);
    }
  });

  it("deletes the archive after a good install", async () => {
    await installBinary(pin, archive, binRoot);
    await expect(stat(archive)).rejects.toThrow();
  });

  it("leaves no install and keeps nothing extracted on a binary sha mismatch", async () => {
    const bad = { ...pin, binarySha256: "f".repeat(64) };
    await expect(installBinary(bad, archive, binRoot)).rejects.toMatchObject({
      code: NodeBinaryErrorCode.VERIFICATION_FAILED,
      message: "Download failed verification",
    });
    expect(await readdir(binRoot)).toEqual([]);
  });

  it("fails with EXTRACT_FAILED when the member is missing", async () => {
    const missing = { ...pin, binaryPath: "pkg/bin/other" };
    await expect(
      installBinary(missing, archive, binRoot),
    ).rejects.toMatchObject({ code: NodeBinaryErrorCode.EXTRACT_FAILED });
    expect(await readdir(binRoot)).toEqual([]);
  });

  it("cleans a stale tmp dir left by a killed install", async () => {
    const stale = join(binRoot, "nimbus-26.11.2.tmp-dead");
    await mkdir(stale, { recursive: true });
    await writeFile(join(stale, "fake-node"), BINARY);
    await installBinary(pin, archive, binRoot);
    expect(await readdir(binRoot)).toEqual(["nimbus-26.11.2"]);
  });
});

describe("installBinary with locked files (Windows antivirus)", () => {
  it("retries a rename that a scanner briefly blocks", async () => {
    vi.mocked(rename)
      .mockRejectedValueOnce(lockError("EPERM"))
      .mockRejectedValueOnce(lockError("EBUSY"));
    const path = await installBinary(pin, archive, binRoot);
    expect(await readFile(path)).toEqual(BINARY);
  });

  it("keeps the real failure when cleaning up also fails", async () => {
    const bad = { ...pin, binarySha256: "f".repeat(64) };
    vi.mocked(rm).mockImplementation(async (path) => {
      if (String(path).includes(".tmp-")) throw lockError("EBUSY");
    });
    await expect(installBinary(bad, archive, binRoot)).rejects.toMatchObject({
      code: NodeBinaryErrorCode.VERIFICATION_FAILED,
    });
  });
});

afterEach(async () => {
  const actual =
    await vi.importActual<typeof import("node:fs/promises")>(
      "node:fs/promises",
    );
  vi.mocked(rename).mockReset().mockImplementation(actual.rename);
  vi.mocked(rm).mockReset().mockImplementation(actual.rm);
});

describe("verifyInstalledBinary", () => {
  it("returns the path of an intact install", async () => {
    const path = await installBinary(pin, archive, binRoot);
    expect(await verifyInstalledBinary(pin, binRoot)).toBe(path);
  });

  it("removes a tampered install and fails verification", async () => {
    const path = await installBinary(pin, archive, binRoot);
    await appendFile(path, "x");
    await expect(verifyInstalledBinary(pin, binRoot)).rejects.toMatchObject({
      code: NodeBinaryErrorCode.VERIFICATION_FAILED,
    });
    await expect(stat(installDir(pin, binRoot))).rejects.toThrow();
  });

  it("reports NOT_INSTALLED when nothing is installed", async () => {
    await expect(verifyInstalledBinary(pin, binRoot)).rejects.toMatchObject({
      code: NodeBinaryErrorCode.NOT_INSTALLED,
    });
  });

  it("does not count a stale tmp dir as installed", async () => {
    const stale = join(binRoot, "nimbus-26.11.2.tmp-dead");
    await mkdir(stale, { recursive: true });
    await writeFile(join(stale, "fake-node"), BINARY);
    await expect(verifyInstalledBinary(pin, binRoot)).rejects.toMatchObject({
      code: NodeBinaryErrorCode.NOT_INSTALLED,
    });
  });
});

describe.runIf(process.platform === "win32")(
  "zip archives (Windows tar)",
  () => {
    it("installs geth.exe from a .zip", async () => {
      const src = join(dir, "zipsrc");
      await mkdir(join(src, "geth-dir"), { recursive: true });
      await writeFile(join(src, "geth-dir", "geth.exe"), BINARY);
      const zip = join(dir, "geth.zip");
      await run("tar", ["-a", "-cf", zip, "-C", src, "geth-dir"]);
      const zipPin = {
        ...pin,
        client: "geth" as const,
        binaryPath: "geth-dir/geth.exe",
      };
      const path = await installBinary(zipPin, zip, binRoot);
      expect(await readFile(path)).toEqual(BINARY);
    });
  },
);
