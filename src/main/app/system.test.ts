import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEVNET,
  EndpointKind,
  MAINNET,
  type ChainParams,
  type GatewayEndpoint,
} from "../network/networkProfiles";
import {
  devnetChainIdOf,
  FALLBACK_BUILD_ID,
  readAppInfo,
  stakingAvailabilityOf,
} from "./system";

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({ app: {}, ipcMain: {} }));

const GATEWAY: GatewayEndpoint = {
  id: "gw1",
  kind: EndpointKind.PUBLIC,
  rpcUrl: "https://rpc.gateway.example",
  beaconUrl: "https://beacon.gateway.example",
  pins: [],
};
const PARAMS: ChainParams = {
  genesisValidatorsRoot: `0x${"11".repeat(32)}`,
  genesisForkVersion: "0x10000000",
  capellaForkVersion: "0x40000000",
  beaconGenesisTime: 1_700_000_000,
  slotDurationMs: 6_000,
  depositContract: { address: `0x${"22".repeat(20)}`, block: 0 },
};
const DEV_RUN = {
  rpcUrl: "http://127.0.0.1:8586",
  beaconUrl: "http://127.0.0.1:8587",
};
const REGISTRY = `0x${"33".repeat(20)}`;

describe("stakingAvailabilityOf", () => {
  it("hides staking on mainnet without gateways", () => {
    const profile = { ...MAINNET, chainParams: PARAMS, endpoints: [] };

    expect(stakingAvailabilityOf(profile, null)).toEqual({
      isStakingAvailable: false,
      isDelegationAvailable: false,
    });
  });

  it("hides staking on mainnet with gateways while chainParams is null", () => {
    const profile = { ...MAINNET, endpoints: [GATEWAY] };

    expect(stakingAvailabilityOf(profile, null)).toEqual({
      isStakingAvailable: false,
      isDelegationAvailable: false,
    });
  });

  it("shows staking but not delegation with gateways, params and no registry", () => {
    const profile = { ...MAINNET, chainParams: PARAMS, endpoints: [GATEWAY] };

    expect(stakingAvailabilityOf(profile, null)).toEqual({
      isStakingAvailable: true,
      isDelegationAvailable: false,
    });
  });

  it("shows delegation once the pool registry exists", () => {
    const profile = {
      ...MAINNET,
      chainParams: PARAMS,
      stakingPoolRegistry: REGISTRY,
      endpoints: [GATEWAY],
    };

    expect(stakingAvailabilityOf(profile, null).isDelegationAvailable).toBe(
      true,
    );
  });

  it("counts a devnet dev run's env endpoint as a gateway", () => {
    const profile = { ...DEVNET, chainParams: PARAMS, endpoints: [] };

    expect(stakingAvailabilityOf(profile, DEV_RUN)).toEqual({
      isStakingAvailable: true,
      isDelegationAvailable: true,
    });
  });

  it("shows staking on a devnet dev run with the pinned devnet chain config", () => {
    const profile = { ...DEVNET, endpoints: [] };

    expect(stakingAvailabilityOf(profile, DEV_RUN)).toEqual({
      isStakingAvailable: true,
      isDelegationAvailable: true,
    });
  });
});

describe("devnetChainIdOf", () => {
  it("gives the devnet chain ID in a devnet session", () => {
    expect(devnetChainIdOf({ ...DEVNET, endpoints: [] })).toBe(19129);
  });

  it("gives null on mainnet", () => {
    expect(devnetChainIdOf({ ...MAINNET, endpoints: [] })).toBeNull();
  });
});

describe("readAppInfo", () => {
  let appRoot: string;

  beforeEach(async () => {
    appRoot = await mkdtemp(join(tmpdir(), "cointmu-app-info-"));
    await writeFile(
      join(appRoot, "package.json"),
      JSON.stringify({ version: "1.6.17", codename: "Siren" }),
    );
  });

  afterEach(async () => {
    await rm(appRoot, { recursive: true, force: true });
  });

  it("reads version, codename and build id", async () => {
    await writeFile(
      join(appRoot, "build-info.json"),
      JSON.stringify({ build: "6dc5db9b" }),
    );

    expect(readAppInfo(appRoot)).toEqual({
      version: "1.6.17",
      codename: "Siren",
      build: "6dc5db9b",
    });
  });

  it("falls back when build-info.json is missing", () => {
    expect(readAppInfo(appRoot).build).toBe(FALLBACK_BUILD_ID);
  });

  it("falls back when build-info.json has no build id", async () => {
    await writeFile(join(appRoot, "build-info.json"), "{}");

    expect(readAppInfo(appRoot).build).toBe(FALLBACK_BUILD_ID);
  });
});
