import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureGethGenesis, GethGenesisError } from "./gethGenesis";

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "cointmu-geth-genesis-"));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function options(
  run: (file: string, args: readonly string[]) => Promise<void>,
) {
  return {
    binaryPath: "/bin/geth",
    dataDir,
    genesisPath: "/cfg/genesis.json",
    run,
  };
}

describe("ensureGethGenesis", () => {
  it("runs geth init when chaindata is absent", async () => {
    const run = vi.fn(async () => undefined);

    const result = await ensureGethGenesis(options(run));

    expect(result).toBe("initialized");
    expect(run).toHaveBeenCalledWith("/bin/geth", [
      "init",
      "--datadir",
      dataDir,
      "/cfg/genesis.json",
    ]);
  });

  it("skips init when chaindata exists", async () => {
    mkdirSync(join(dataDir, "geth", "chaindata"), { recursive: true });
    const run = vi.fn(async () => undefined);

    const result = await ensureGethGenesis(options(run));

    expect(result).toBe("existing");
    expect(run).not.toHaveBeenCalled();
  });

  it("throws GethGenesisError with stderr when init exits non-zero", async () => {
    const failure = Object.assign(new Error("exit 1"), {
      stderr: "Fatal: invalid genesis file: bad chain config",
    });
    const run = vi.fn(async () => {
      throw failure;
    });

    const attempt = ensureGethGenesis(options(run));

    await expect(attempt).rejects.toBeInstanceOf(GethGenesisError);
    await expect(attempt).rejects.toThrow("invalid genesis file");
  });
});
