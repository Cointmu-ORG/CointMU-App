import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkFullModeResources,
  MIN_FREE_DISK_BYTES,
  MIN_TOTAL_RAM_BYTES,
} from "./fullModeResources";

const GIB = 1024 ** 3;
const BLOCK_BYTES = 4096;

let root = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "full-resources-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A file system with `freeBytes` free; records the paths it was asked. */
function fakeStatfs(freeBytes: number) {
  const paths: string[] = [];
  const statfs = async (path: string) => {
    paths.push(path);
    return { bavail: Math.floor(freeBytes / BLOCK_BYTES), bsize: BLOCK_BYTES };
  };
  return { statfs, paths };
}

describe("checkFullModeResources", () => {
  it("is enough at exactly the minimums", async () => {
    const { statfs } = fakeStatfs(MIN_FREE_DISK_BYTES);

    const check = await checkFullModeResources({
      nodeRoot: root,
      statfs,
      totalMemBytes: MIN_TOTAL_RAM_BYTES,
    });

    expect(check).toEqual({
      isEnough: true,
      freeDiskBytes: MIN_FREE_DISK_BYTES,
      totalRamBytes: MIN_TOTAL_RAM_BYTES,
      shortfall: [],
    });
  });

  it("accepts an 8 GB laptop that reports 7.6 GiB", async () => {
    const { statfs } = fakeStatfs(100 * GIB);

    const check = await checkFullModeResources({
      nodeRoot: root,
      statfs,
      totalMemBytes: 7.6 * GIB,
    });

    expect(check.isEnough).toBe(true);
  });

  it("reports disk below the minimum", async () => {
    const { statfs } = fakeStatfs(MIN_FREE_DISK_BYTES - BLOCK_BYTES);

    const check = await checkFullModeResources({
      nodeRoot: root,
      statfs,
      totalMemBytes: 16 * GIB,
    });

    expect(check.isEnough).toBe(false);
    expect(check.shortfall).toEqual(["disk"]);
  });

  it("reports RAM below the minimum", async () => {
    const { statfs } = fakeStatfs(100 * GIB);

    const check = await checkFullModeResources({
      nodeRoot: root,
      statfs,
      totalMemBytes: MIN_TOTAL_RAM_BYTES - 1,
    });

    expect(check.isEnough).toBe(false);
    expect(check.shortfall).toEqual(["ram"]);
  });

  it("reports both when both are short", async () => {
    const { statfs } = fakeStatfs(GIB);

    const check = await checkFullModeResources({
      nodeRoot: root,
      statfs,
      totalMemBytes: 4 * GIB,
    });

    expect(check.shortfall).toEqual(["disk", "ram"]);
  });

  it("measures the closest existing folder when node/ does not exist yet", async () => {
    const { statfs, paths } = fakeStatfs(100 * GIB);

    await checkFullModeResources({
      nodeRoot: join(root, "node"),
      statfs,
      totalMemBytes: 16 * GIB,
    });

    expect(paths).toEqual([root]);
  });
});
