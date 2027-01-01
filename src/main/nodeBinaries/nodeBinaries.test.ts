import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchLike } from "./chromiumFetch";
import { NodeBinaryErrorCode } from "./nodeBinaryError";
import {
  ensureNodeBinary,
  nodeBinRoot,
  pruneOldVersions,
  verifyNodeBinary,
} from "./nodeBinaries";
import { getBinaryPin, type BinaryPin, type NodeClient } from "./pins";

vi.mock("electron", () => ({ net: { request: vi.fn() } }));
vi.mock("./pins", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pins")>()),
  getBinaryPin: vi.fn(),
}));

const run = promisify(execFile);
const BINARY = Buffer.from("#!/bin/sh\necho fake geth\n");
const MEMBER = "pkg/geth";
const NO_ACCESS_MODE = 0o000;
const PARTIAL_DIR = ".partial";
const VERSIONS: Record<NodeClient, string> = {
  geth: "1.17.11",
  nimbus: "26.11.2",
};

let dir: string;
let binRoot: string;
let archiveBytes: Buffer;

async function makeArchive(): Promise<Buffer> {
  const src = join(dir, "src");
  await mkdir(join(src, "pkg"), { recursive: true });
  await writeFile(join(src, MEMBER), BINARY);
  const out = join(dir, "fake.tar.gz");
  await run("tar", ["-czf", out, "-C", src, "pkg"]);
  return readFile(out);
}

function pinFor(client: NodeClient): BinaryPin {
  return {
    client,
    version: VERSIONS[client],
    forks: [],
    url: `https://downloads.example/${client}.tar.gz`,
    archiveSha256: createHash("sha256").update(archiveBytes).digest("hex"),
    archiveBytes: archiveBytes.length,
    binaryPath: MEMBER,
    binarySha256: createHash("sha256").update(BINARY).digest("hex"),
  };
}

function servingArchive(): { calls: () => number; fetchImpl: FetchLike } {
  let count = 0;
  const fetchImpl: FetchLike = async () => {
    count += 1;
    return new Response(new Uint8Array(archiveBytes), { status: 200 });
  };
  return { calls: () => count, fetchImpl };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "node-binaries-"));
  binRoot = nodeBinRoot(dir);
  archiveBytes = await makeArchive();
  vi.mocked(getBinaryPin).mockImplementation((client) => pinFor(client));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("nodeBinRoot", () => {
  it("is <userData>/node/bin", () => {
    expect(nodeBinRoot("/u")).toBe(join("/u", "node", "bin"));
  });
});

describe("ensureNodeBinary", () => {
  it("asks with the archive size before any request, then installs", async () => {
    const server = servingArchive();
    const confirmDownload = vi.fn(async () => server.calls() === 0);
    const path = await ensureNodeBinary("geth", {
      binRoot,
      confirmDownload,
      fetchImpl: server.fetchImpl,
    });
    expect(confirmDownload).toHaveBeenCalledWith(archiveBytes.length);
    expect(await readFile(path)).toEqual(BINARY);
    expect(await verifyNodeBinary("geth", binRoot)).toBe(path);
  });

  it("reports the download, and nothing once the binary is installed", async () => {
    const onProgress = vi.fn();
    const deps = {
      binRoot,
      confirmDownload: async () => true,
      fetchImpl: servingArchive().fetchImpl,
      onProgress,
    };
    await ensureNodeBinary("geth", deps);
    expect(onProgress).toHaveBeenLastCalledWith(
      archiveBytes.length,
      archiveBytes.length,
    );

    onProgress.mockClear();
    await ensureNodeBinary("geth", deps);
    expect(onProgress).not.toHaveBeenCalled();
  });

  it("does not ask or download when the pinned version is installed", async () => {
    const server = servingArchive();
    const confirmDownload = vi.fn(async () => true);
    const deps = { binRoot, confirmDownload, fetchImpl: server.fetchImpl };
    await ensureNodeBinary("geth", deps);
    await ensureNodeBinary("geth", deps);
    expect(confirmDownload).toHaveBeenCalledTimes(1);
    expect(server.calls()).toBe(1);
  });

  it("stops with DECLINED and sends nothing when the user says no", async () => {
    const server = servingArchive();
    await expect(
      ensureNodeBinary("geth", {
        binRoot,
        confirmDownload: async () => false,
        fetchImpl: server.fetchImpl,
      }),
    ).rejects.toMatchObject({ code: NodeBinaryErrorCode.DECLINED });
    expect(server.calls()).toBe(0);
  });

  it("shares one download between concurrent calls", async () => {
    const server = servingArchive();
    const confirmDownload = vi.fn(async () => true);
    const deps = { binRoot, confirmDownload, fetchImpl: server.fetchImpl };
    const [first, second] = await Promise.all([
      ensureNodeBinary("geth", deps),
      ensureNodeBinary("geth", deps),
    ]);
    expect(first).toBe(second);
    expect(server.calls()).toBe(1);
    expect(confirmDownload).toHaveBeenCalledTimes(1);
  });

  it.skipIf(process.platform === "win32")(
    "surfaces a read error of the installed binary instead of downloading again",
    async () => {
      const server = servingArchive();
      const confirmDownload = vi.fn(async () => true);
      const deps = { binRoot, confirmDownload, fetchImpl: server.fetchImpl };
      const path = await ensureNodeBinary("geth", deps);
      await chmod(path, NO_ACCESS_MODE);
      await expect(ensureNodeBinary("geth", deps)).rejects.toMatchObject({
        code: "EACCES",
      });
      expect(confirmDownload).toHaveBeenCalledTimes(1);
    },
  );

  it("tries again on the next call after a failed one", async () => {
    let healthy = false;
    const fetchImpl: FetchLike = async () =>
      healthy
        ? new Response(new Uint8Array(archiveBytes), { status: 200 })
        : new Response("down", { status: 503 });
    const deps = {
      binRoot,
      confirmDownload: async () => true,
      fetchImpl,
      retryDelayMs: 0,
    };
    await expect(ensureNodeBinary("geth", deps)).rejects.toMatchObject({
      code: NodeBinaryErrorCode.DOWNLOAD_FAILED,
    });
    healthy = true;
    await expect(ensureNodeBinary("geth", deps)).resolves.toContain(
      "geth-1.17.11",
    );
  });

  it("asks only for the bytes a kept partial still misses", async () => {
    const kept = Math.floor(archiveBytes.length / 2);
    await mkdir(join(binRoot, PARTIAL_DIR), { recursive: true });
    await writeFile(
      join(binRoot, PARTIAL_DIR, "geth.tar.gz"),
      archiveBytes.subarray(0, kept),
    );
    const confirmDownload = vi.fn(async () => false);
    await expect(
      ensureNodeBinary("geth", {
        binRoot,
        confirmDownload,
        fetchImpl: servingArchive().fetchImpl,
      }),
    ).rejects.toMatchObject({ code: NodeBinaryErrorCode.DECLINED });
    expect(confirmDownload).toHaveBeenCalledWith(archiveBytes.length - kept);
  });

  it("runs separately for calls with another binRoot", async () => {
    const server = servingArchive();
    const confirmDownload = async () => true;
    const otherRoot = nodeBinRoot(join(dir, "other"));
    const [first, second] = await Promise.all([
      ensureNodeBinary("geth", { binRoot, confirmDownload, ...server }),
      ensureNodeBinary("geth", {
        binRoot: otherRoot,
        confirmDownload,
        ...server,
      }),
    ]);
    expect(first.startsWith(binRoot)).toBe(true);
    expect(second.startsWith(otherRoot)).toBe(true);
    expect(server.calls()).toBe(2);
  });
});

describe("pruneOldVersions", () => {
  it("removes only the client's other versions", async () => {
    for (const name of [
      "geth-1.17.10",
      "geth-1.17.11",
      "nimbus-26.11.2",
      ".partial",
    ]) {
      await mkdir(join(binRoot, name), { recursive: true });
    }
    await pruneOldVersions("geth", binRoot);
    expect((await readdir(binRoot)).sort()).toEqual([
      ".partial",
      "geth-1.17.11",
      "nimbus-26.11.2",
    ]);
  });

  it("removes kept archives except another client's pinned one", async () => {
    const partialDir = join(binRoot, PARTIAL_DIR);
    await mkdir(partialDir, { recursive: true });
    for (const name of ["geth.tar.gz", "geth-old.tar.gz", "nimbus.tar.gz"]) {
      await writeFile(join(partialDir, name), "bytes");
    }
    await pruneOldVersions("geth", binRoot);
    expect(await readdir(partialDir)).toEqual(["nimbus.tar.gz"]);
  });

  it("does nothing when no binary was ever downloaded", async () => {
    await expect(pruneOldVersions("geth", binRoot)).resolves.toBeUndefined();
  });
});
