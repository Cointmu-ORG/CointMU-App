import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findChainConfigMismatches } from "./chainConfigFiles";
import { DEVNET, MAINNET } from "./networkProfiles";

const CHAIN_CONFIG_ROOT = join(__dirname, "chain-config");

describe("findChainConfigMismatches", () => {
  it.each([MAINNET, DEVNET])(
    "finds the $id files in the repository matching their pins",
    async (profile) => {
      const dir = join(CHAIN_CONFIG_ROOT, profile.id);

      expect(await findChainConfigMismatches(dir, profile.chainConfig)).toEqual(
        [],
      );
    },
  );

  describe("on a copy", () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "cointmu-chain-config-"));
      cpSync(join(CHAIN_CONFIG_ROOT, MAINNET.id), dir, { recursive: true });
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it("reports a changed file", async () => {
      writeFileSync(join(dir, "genesis.ssz"), "tampered");

      expect(await findChainConfigMismatches(dir, MAINNET.chainConfig)).toEqual(
        ["genesis.ssz"],
      );
    });

    it("reports a missing file", async () => {
      rmSync(join(dir, "config.yaml"));

      expect(await findChainConfigMismatches(dir, MAINNET.chainConfig)).toEqual(
        ["config.yaml"],
      );
    });

    it("refuses another profile's pins", async () => {
      const mismatches = await findChainConfigMismatches(
        dir,
        DEVNET.chainConfig,
      );

      // The boot files are empty in both profiles.
      expect(mismatches).toEqual([
        "config.yaml",
        "genesis.ssz",
        "genesis.json",
      ]);
    });
  });
});
