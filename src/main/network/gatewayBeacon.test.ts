import { describe, expect, it } from "vitest";
import { createBeaconClient } from "../beacon/beaconClient";
import { createEndpointSelector } from "./endpointSelector";
import {
  createFakeGateway,
  DEPOSIT_ADDRESS,
  DEVNET_ROOT,
} from "./fakeGateway.fixtures";
import { makeRoutedBeaconFetch } from "./gatewayBeacon";
import { probeBeacon, probeExecution } from "./gatewayProbe";
import type { ChainParams } from "./networkProfiles";

const DEVNET_CHAIN_ID = 19129;
const PARAMS: ChainParams = {
  genesisValidatorsRoot: DEVNET_ROOT,
  genesisForkVersion: "0x10000000",
  capellaForkVersion: "0x40000000",
  beaconGenesisTime: 1_700_000_000,
  slotDurationMs: 6_000,
  depositContract: { address: DEPOSIT_ADDRESS, block: 0 },
};

/** Gateways a, b… behind a real selector; a is the fastest. */
async function gateways(count: number, params: ChainParams | null = PARAMS) {
  const fakes = Array.from({ length: count }, () => {
    const fake = createFakeGateway();
    const paths: string[] = [];
    const fetch: typeof globalThis.fetch = (input, init) => {
      paths.push(new URL(String(input)).pathname);
      return fake.fetch(input, init);
    };
    return { state: fake.state, fetch, paths };
  });
  let latency = 0;
  const selector = createEndpointSelector({
    endpoints: fakes.map((fake, index) => ({
      id: String.fromCharCode(97 + index),
      rpcUrl: `https://gw${index}.test`,
      beaconUrl: `https://gw${index}.test`,
      fetch: fake.fetch,
    })),
    probeExecution: async (endpoint) => {
      const probe = await probeExecution(endpoint, DEVNET_CHAIN_ID);
      return probe.isOk ? { ...probe, latencyMs: ++latency } : probe;
    },
    probeBeacon: (endpoint) => probeBeacon(endpoint, DEVNET_CHAIN_ID, params),
    now: () => 0,
  });
  await selector.probeAll();
  fakes.forEach((fake) => fake.paths.splice(0));
  const client = createBeaconClient("", makeRoutedBeaconFetch(selector));
  return { fakes, client };
}

describe("makeRoutedBeaconFetch: the beacon client on gateways", () => {
  it("sends reads to the selected gateway's beacon origin", async () => {
    const { fakes, client } = await gateways(2);

    await expect(client.slotDurationMs()).resolves.toBe(6_000);

    expect(fakes[0].paths.length).toBe(1);
    expect(fakes[1].paths).toEqual([]);
  });

  it("retries once on the next beacon gateway when the first does not answer", async () => {
    const { fakes, client } = await gateways(2);
    fakes[0].state.isDown = true;

    await expect(client.slotDurationMs()).resolves.toBe(6_000);

    expect(fakes[1].paths.length).toBe(1);
  });

  it("fails closed while the profile has no pinned chain params", async () => {
    const { fakes, client } = await gateways(2, null);

    await expect(client.slotDurationMs()).rejects.toThrow("chain checks");

    expect(fakes.flatMap((fake) => fake.paths)).toEqual([]);
  });

  it("returns a 404 as an answer, without failing over", async () => {
    const { fakes, client } = await gateways(2);

    await expect(client.proposerDuties(1)).rejects.toThrow("HTTP 404");

    expect(fakes[1].paths).toEqual([]);
  });
});
