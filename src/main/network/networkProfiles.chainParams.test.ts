import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEVNET, MAINNET } from "./networkProfiles";

// genesis.ssz (BeaconState) starts with genesis_time (uint64, little-endian)
// and genesis_validators_root (32 bytes).
const VALIDATORS_ROOT_START = 8;
const VALIDATORS_ROOT_END = 40;

// Mainnet joins by itself once its real chain config replaces the placeholder.
const PROFILES = [DEVNET, MAINNET].flatMap(({ id, chainId, chainParams }) =>
  chainParams === null ? [] : [{ id, chainId, chainParams }],
);

describe.each(PROFILES)(
  "$id chain parameters",
  ({ id, chainId, chainParams }) => {
    const file = (name: string): Buffer =>
      readFileSync(join(__dirname, "chain-config", id, name));
    const configValue = (name: string): string | undefined =>
      new RegExp(`^${name}: (\\S+)`, "m").exec(
        file("config.yaml").toString("utf8"),
      )?.[1];

    it("match the pinned config.yaml", () => {
      expect({
        genesisForkVersion: configValue("GENESIS_FORK_VERSION"),
        capellaForkVersion: configValue("CAPELLA_FORK_VERSION"),
        slotDurationMs: configValue("SLOT_DURATION_MS"),
        depositChainId: configValue("DEPOSIT_CHAIN_ID"),
        depositContract: configValue("DEPOSIT_CONTRACT_ADDRESS")?.toLowerCase(),
      }).toEqual({
        genesisForkVersion: chainParams.genesisForkVersion,
        capellaForkVersion: chainParams.capellaForkVersion,
        slotDurationMs: String(chainParams.slotDurationMs),
        depositChainId: String(chainId),
        depositContract: chainParams.depositContract.address.toLowerCase(),
      });
    });

    it("match the pinned genesis.ssz", () => {
      const state = file("genesis.ssz");
      const root = state.subarray(VALIDATORS_ROOT_START, VALIDATORS_ROOT_END);

      expect(Number(state.readBigUInt64LE(0))).toBe(
        chainParams.beaconGenesisTime,
      );
      expect(`0x${root.toString("hex")}`).toBe(
        chainParams.genesisValidatorsRoot,
      );
    });

    it("match the pinned genesis.json", () => {
      const { config } = JSON.parse(file("genesis.json").toString("utf8")) as {
        config: { chainId: number; depositContractAddress: string };
      };

      expect(config.chainId).toBe(chainId);
      expect(config.depositContractAddress.toLowerCase()).toBe(
        chainParams.depositContract.address.toLowerCase(),
      );
    });
  },
);
