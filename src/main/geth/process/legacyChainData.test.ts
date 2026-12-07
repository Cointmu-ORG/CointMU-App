import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  deleteLegacyChainData,
  legacyChainDataDir,
  legacyChainDataSizeBytes,
} from "./legacyChainData";

let dataDir: string;

async function put(relativePath: string, content = "x"): Promise<void> {
  const path = join(dataDir, relativePath);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, content);
}

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "legacy-chain-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("legacy 1.x chain data", () => {
  it("is <datadir>/geth", () => {
    expect(legacyChainDataDir(dataDir)).toBe(join(dataDir, "geth"));
  });

  it("size is 0 when there is no 1.x datadir", async () => {
    expect(await legacyChainDataSizeBytes(join(dataDir, "missing"))).toBe(0);
  });

  it("counts only the geth folder", async () => {
    await put("geth/chaindata/x", "12345");
    await put("keystore/UTC--a", "secret-key-file");

    expect(await legacyChainDataSizeBytes(dataDir)).toBe(5);
  });

  it("deletes <datadir>/geth and keeps keystore/ and other files", async () => {
    await put("geth/chaindata/x");
    await put("geth/chaindata.corrupt-1/y");
    await put("geth/nodekey");
    await put("keystore/UTC--a");
    await put("other.txt");

    await deleteLegacyChainData(dataDir);

    expect((await readdir(dataDir)).sort()).toEqual(["keystore", "other.txt"]);
    expect(await readdir(join(dataDir, "keystore"))).toEqual(["UTC--a"]);
  });

  it("is a no-op when there is nothing to delete", async () => {
    await expect(deleteLegacyChainData(dataDir)).resolves.toBeUndefined();
  });
});
