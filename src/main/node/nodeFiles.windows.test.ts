// The order of steps on Windows, with PowerShell mocked. That Nimbus accepts
// the real ACL is checked by nimbusKeyLoad.e2e.test.ts on a Windows runner.
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Callback = (error: Error | null) => void;
interface RunOptions {
  readonly env: Record<string, string>;
}

const execFile = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ execFile }));

import { writeOwnerOnlyFile } from "./nodeFiles";

const realPlatform = process.platform;
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cointmu-node-files-win-"));
  Object.defineProperty(process, "platform", { value: "win32" });
});

afterEach(() => {
  Object.defineProperty(process, "platform", { value: realPlatform });
  rmSync(root, { recursive: true, force: true });
  execFile.mockReset();
});

describe("writeOwnerOnlyFile on Windows", () => {
  it("restricts the file before the secret goes into it", async () => {
    const restricted: { path: string; text: string }[] = [];
    execFile.mockImplementation(
      (_file: string, _args: string[], options: RunOptions, done: Callback) => {
        const path = options.env.COINTMU_OWNER_ONLY_PATHS;
        restricted.push({ path, text: readFileSync(path, "utf8") });
        done(null);
      },
    );

    await writeOwnerOnlyFile(join(root, "secret"), "the password");

    expect(restricted).toEqual([{ path: join(root, "secret.tmp"), text: "" }]);
    expect(readFileSync(join(root, "secret"), "utf8")).toBe("the password");
    expect(readdirSync(root)).toEqual(["secret"]);
  });

  it("writes no secret when the file cannot be restricted", async () => {
    execFile.mockImplementation(
      (_file: string, _args: string[], _options: RunOptions, done: Callback) =>
        done(new Error("no PowerShell")),
    );

    await expect(
      writeOwnerOnlyFile(join(root, "secret"), "the password"),
    ).rejects.toThrow("no PowerShell");

    expect(existsSync(join(root, "secret"))).toBe(false);
    expect(readFileSync(join(root, "secret.tmp"), "utf8")).toBe("");
  });
});
