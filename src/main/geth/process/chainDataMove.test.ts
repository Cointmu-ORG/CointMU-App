import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  deleteOldChainData,
  moveChainData,
  storedDataRoot,
  type ChainDataMoveDeps,
} from "./chainDataMove";
import { checkTarget, removeCopy, treeStats } from "./chainDataCopy";

// The launch-time startup is over unless a test says otherwise.
const startup = vi.hoisted(() => ({ isInProgress: false }));
vi.mock("./nodeStartup", () => ({
  isStartupInProgress: () => startup.isInProgress,
  assertNodeStarted: () => {
    if (startup.isInProgress) throw new Error("NODE_STARTING");
  },
}));

let base: string;
let oldRoot: string;

/** The validator data lives here, apart from the chain data (L15). */
const nodeRoot = (): string => join(base, "user-data", "node");

/** A data root like geth's: two networks, nested chaindata, a PID file. */
async function seedRoot(root: string): Promise<void> {
  await mkdir(join(root, "19129", "geth", "chaindata"), { recursive: true });
  await mkdir(join(root, "7013", "geth"), { recursive: true });
  await writeFile(
    join(root, "19129", "geth", "chaindata", "000001.log"),
    "a".repeat(1000),
  );
  await writeFile(join(root, "19129", "geth", "nodekey"), "key");
  await writeFile(join(root, "7013", "geth", "LOCK"), "");
  await writeFile(join(root, "geth.pid"), "4242");
}

function deps(overrides: Partial<ChainDataMoveDeps> = {}) {
  let root = oldRoot;
  return {
    currentRoot: () => root,
    nodeRoot: nodeRoot(),
    stopNode: vi.fn(() => Promise.resolve()),
    startNode: vi.fn(() => Promise.resolve()),
    saveRoot: vi.fn((next: string) => {
      root = next;
    }),
    freeBytes: vi.fn(() => Promise.resolve(Number.MAX_SAFE_INTEGER)),
    ...overrides,
  };
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "chaindata-move-"));
  oldRoot = join(base, "old");
  await seedRoot(oldRoot);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe("moveChainData", () => {
  it("copies everything but the PID file, saves the new root and restarts there", async () => {
    const target = join(base, "new", "chain");
    const hooks = deps();

    const result = await moveChainData(target, hooks);

    expect(result).toEqual({ ok: true, oldRoot });
    expect(hooks.stopNode).toHaveBeenCalledOnce();
    expect(hooks.saveRoot).toHaveBeenCalledWith(target);
    expect(hooks.startNode).toHaveBeenCalledOnce();
    expect(vi.mocked(hooks.stopNode).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(hooks.saveRoot).mock.invocationCallOrder[0],
    );
    expect(await treeStats(target)).toEqual(await treeStats(oldRoot));
    expect(existsSync(join(target, "geth.pid"))).toBe(false);
    expect(
      await readFile(join(target, "19129", "geth", "nodekey"), "utf8"),
    ).toBe("key");
    // The old data stays until the user deletes it.
    expect(existsSync(join(oldRoot, "19129", "geth", "nodekey"))).toBe(true);
  });

  it("refuses while the launch-time startup runs, before stopping anything", async () => {
    startup.isInProgress = true;
    const hooks = deps();

    const result = await moveChainData(join(base, "new"), hooks);
    startup.isInProgress = false;

    expect(result).toEqual({ ok: false, error: "NODE_STARTING" });
    expect(hooks.stopNode).not.toHaveBeenCalled();
    expect(hooks.startNode).not.toHaveBeenCalled();
    expect(existsSync(join(base, "new"))).toBe(false);
  });

  it("refuses a target without room, before stopping anything", async () => {
    const hooks = deps({ freeBytes: vi.fn(() => Promise.resolve(10)) });

    const result = await moveChainData(join(base, "small"), hooks);

    expect(result).toEqual({ ok: false, error: "NOT_ENOUGH_SPACE" });
    expect(hooks.stopNode).not.toHaveBeenCalled();
    expect(hooks.startNode).not.toHaveBeenCalled();
    expect(existsSync(join(base, "small"))).toBe(false);
  });

  it("keeps the old root and removes the partial copy when copying fails midway", async () => {
    const target = join(base, "half");
    const hooks = deps({
      copy: async (_from, to) => {
        await mkdir(join(to, "19129"), { recursive: true });
        await writeFile(join(to, "19129", "partial"), "x");
        throw new Error("EIO: disk unplugged");
      },
    });

    const result = await moveChainData(target, hooks);

    expect(result).toEqual({ ok: false, error: "COPY_FAILED" });
    expect(hooks.saveRoot).not.toHaveBeenCalled();
    expect(hooks.startNode).toHaveBeenCalledOnce();
    expect(hooks.currentRoot()).toBe(oldRoot);
    expect(existsSync(target)).toBe(false);
    expect(await treeStats(oldRoot)).toEqual({ files: 3, bytes: 1003 });
  });

  it("fails verification when the copy is incomplete, and empties a folder it did not create", async () => {
    const target = join(base, "empty-existing");
    await mkdir(target);
    const hooks = deps({
      copy: async (_from, to) => {
        await writeFile(join(to, "only-one"), "x");
      },
    });

    const result = await moveChainData(target, hooks);

    expect(result).toEqual({ ok: false, error: "VERIFY_FAILED" });
    expect(hooks.saveRoot).not.toHaveBeenCalled();
    expect(existsSync(target)).toBe(true);
    expect(await treeStats(target)).toEqual({ files: 0, bytes: 0 });
  });

  it("never empties validator data when a failed copy is cleaned up (L15)", async () => {
    const secret = join(nodeRoot(), "hold", "0xab-1", "secret");
    await mkdir(join(nodeRoot(), "hold", "0xab-1"), { recursive: true });
    await writeFile(secret, "x");

    await expect(
      removeCopy(join(nodeRoot(), "hold"), false, nodeRoot()),
    ).rejects.toThrow(/validator data/);
    expect(existsSync(secret)).toBe(true);
  });
});

describe("checkTarget", () => {
  it.each([
    ["the same folder", () => oldRoot, "SAME_FOLDER"],
    [
      "a folder inside the current one",
      () => join(oldRoot, "sub"),
      "INSIDE_CURRENT",
    ],
    [
      "a new folder in hold/",
      () => join(nodeRoot(), "hold", "chain"),
      "VALIDATOR_FOLDER",
    ],
    [
      "the validators folder",
      () => join(nodeRoot(), "nimbus", "validators"),
      "VALIDATOR_FOLDER",
    ],
  ])("refuses %s", async (_label, target, error) => {
    expect(await checkTarget(oldRoot, target(), nodeRoot())).toBe(error);
  });

  it("accepts a new folder and an empty one", async () => {
    await mkdir(join(base, "empty"));

    expect(
      await checkTarget(oldRoot, join(base, "brand", "new"), nodeRoot()),
    ).toBeNull();
    expect(
      await checkTarget(oldRoot, join(base, "empty"), nodeRoot()),
    ).toBeNull();
  });

  it("refuses a folder that is not empty", async () => {
    await mkdir(join(base, "full"));
    await writeFile(join(base, "full", "photo.jpg"), "x");

    expect(await checkTarget(oldRoot, join(base, "full"), nodeRoot())).toBe(
      "NOT_EMPTY",
    );
  });

  it("refuses a file in place of the folder", async () => {
    await writeFile(join(base, "file"), "x");

    expect(await checkTarget(oldRoot, join(base, "file"), nodeRoot())).toBe(
      "NOT_EMPTY",
    );
  });
});

describe("after a move", () => {
  it("never deletes the folder in use", async () => {
    await expect(
      deleteOldChainData(oldRoot, oldRoot, nodeRoot()),
    ).rejects.toThrow(/in use/);
    expect(existsSync(oldRoot)).toBe(true);
  });

  it("deletes the old folder", async () => {
    await deleteOldChainData(oldRoot, join(base, "new"), nodeRoot());

    expect(existsSync(oldRoot)).toBe(false);
  });

  it("never deletes an old folder that holds the validator data (L15)", async () => {
    const keys = join(nodeRoot(), "nimbus", "validators");
    await mkdir(keys, { recursive: true });

    await expect(
      deleteOldChainData(join(base, "user-data"), oldRoot, nodeRoot()),
    ).rejects.toThrow(/validator data/);
    expect(existsSync(keys)).toBe(true);
  });

  it("falls back to the default when the saved folder is gone", () => {
    expect(storedDataRoot("", () => true)).toBeNull();
    expect(storedDataRoot(undefined, () => true)).toBeNull();
    expect(storedDataRoot("/mnt/usb/chain", () => false)).toBeNull();
    expect(storedDataRoot("/mnt/usb/chain", () => true)).toBe("/mnt/usb/chain");
  });
});
