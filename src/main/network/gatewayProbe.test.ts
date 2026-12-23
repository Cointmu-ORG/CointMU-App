import { describe, expect, it } from "vitest";
import {
  createFakeGateway,
  DEPOSIT_ADDRESS,
  DEVNET_ROOT,
} from "./fakeGateway.fixtures";
import type { RoutedEndpoint } from "./gatewayHttp";
import { ProbeFailure, probeBeacon, probeExecution } from "./gatewayProbe";
import type { ChainParams } from "./networkProfiles";

const CHAIN_ID = 19129;
const PARAMS: ChainParams = {
  genesisValidatorsRoot: DEVNET_ROOT,
  genesisForkVersion: "0x10000000",
  capellaForkVersion: "0x40000000",
  beaconGenesisTime: 1_700_000_000,
  slotDurationMs: 6_000,
  depositContract: { address: DEPOSIT_ADDRESS, block: 0 },
};

function endpointFor(gateway: ReturnType<typeof createFakeGateway>) {
  const endpoint: RoutedEndpoint = {
    id: "gw1",
    rpcUrl: "https://gw1.test:8545",
    beaconUrl: "https://gw1.test:5052",
    fetch: gateway.fetch,
  };
  return endpoint;
}

describe("probeExecution", () => {
  it("passes a synced gateway on the profile chain and reports its head", async () => {
    const gateway = createFakeGateway({ head: 4321 });

    const probe = await probeExecution(endpointFor(gateway), CHAIN_ID);

    expect(probe).toMatchObject({ isOk: true, head: 4321 });
  });

  it("asks the chain ID first", async () => {
    const gateway = createFakeGateway();

    await probeExecution(endpointFor(gateway), CHAIN_ID);

    expect(gateway.state.rpcCalls[0]).toBe("eth_chainId");
  });

  it("fails a gateway on another chain as a chain failure", async () => {
    const gateway = createFakeGateway({ chainId: 1912 });

    const probe = await probeExecution(endpointFor(gateway), CHAIN_ID);

    expect(probe).toEqual({
      isOk: false,
      failure: ProbeFailure.CHAIN,
      reason: "the node is on chain 1912, expected 19129",
    });
    expect(gateway.state.rpcCalls).toEqual(["eth_chainId"]);
  });

  it("fails a syncing gateway as unhealthy", async () => {
    const gateway = createFakeGateway({ isSyncing: true });

    const probe = await probeExecution(endpointFor(gateway), CHAIN_ID);

    expect(probe).toMatchObject({
      isOk: false,
      failure: ProbeFailure.UNHEALTHY,
    });
  });

  it("fails an unreachable gateway as a network failure", async () => {
    const gateway = createFakeGateway({ isDown: true });

    const probe = await probeExecution(endpointFor(gateway), CHAIN_ID);

    expect(probe).toMatchObject({ isOk: false, failure: ProbeFailure.NETWORK });
  });
});

describe("probeBeacon", () => {
  it("passes a synced beacon with the profile's root and deposit contract", async () => {
    const gateway = createFakeGateway();

    expect(await probeBeacon(endpointFor(gateway), CHAIN_ID, PARAMS)).toEqual({
      isOk: true,
    });
  });

  it("accepts the deposit address in any letter case", async () => {
    const gateway = createFakeGateway({
      depositAddress: DEPOSIT_ADDRESS.toLowerCase(),
    });

    expect(
      (await probeBeacon(endpointFor(gateway), CHAIN_ID, PARAMS)).isOk,
    ).toBe(true);
  });

  it("fails closed while the profile has no chain params", async () => {
    const gateway = createFakeGateway();

    expect(await probeBeacon(endpointFor(gateway), CHAIN_ID, null)).toEqual({
      isOk: false,
      failure: ProbeFailure.UNVERIFIED,
      reason: "the profile has no pinned chain params yet",
    });
  });

  it.each([
    [
      "another genesis validators root",
      { genesisValidatorsRoot: `0x${"22".repeat(32)}` },
    ],
    ["another deposit chain", { depositChainId: 1 }],
    ["another deposit contract", { depositAddress: `0x${"33".repeat(20)}` }],
  ])("fails %s as a chain failure", async (_name, overrides) => {
    const gateway = createFakeGateway(overrides);

    const probe = await probeBeacon(endpointFor(gateway), CHAIN_ID, PARAMS);

    expect(probe).toMatchObject({ isOk: false, failure: ProbeFailure.CHAIN });
  });

  it.each([
    ["syncing", { isBeaconSyncing: true }],
    ["optimistic", { isOptimistic: true }],
  ])("fails a %s beacon as unhealthy", async (_name, overrides) => {
    const gateway = createFakeGateway(overrides);

    const probe = await probeBeacon(endpointFor(gateway), CHAIN_ID, PARAMS);

    expect(probe).toMatchObject({
      isOk: false,
      failure: ProbeFailure.UNHEALTHY,
    });
  });

  it("fails an unreachable beacon as a network failure", async () => {
    const gateway = createFakeGateway({ isDown: true });

    const probe = await probeBeacon(endpointFor(gateway), CHAIN_ID, PARAMS);

    expect(probe).toMatchObject({ isOk: false, failure: ProbeFailure.NETWORK });
  });
});
