// Test-only: fake gateways a, b, c… behind a real selector and real probes.

import { createEndpointSelector } from "./endpointSelector";
import {
  createFakeGateway,
  type FakeGatewayState,
} from "./fakeGateway.fixtures";
import type { RoutedEndpoint } from "./gatewayHttp";
import { probeBeacon, probeExecution } from "./gatewayProbe";

export const DEVNET_CHAIN_ID = 19129;
const FIRST_ID_CODE = 97; // "a"

/**
 * @param overrides - One entry per gateway, in latency order (a fastest).
 * @returns The probed selector, each gateway's state (call log cleared), its
 *   endpoints, and the selector's clock.
 */
export async function createGatewayPool(
  overrides: readonly Partial<FakeGatewayState>[],
) {
  const fakes = overrides.map((override) => createFakeGateway(override));
  const endpoints: RoutedEndpoint[] = fakes.map((fake, index) => ({
    id: String.fromCharCode(FIRST_ID_CODE + index),
    rpcUrl: `https://gw${index}.test`,
    beaconUrl: `https://gw${index}.test`,
    fetch: fake.fetch,
  }));
  let latency = 0;
  let nowMs = 0;
  const selector = createEndpointSelector({
    endpoints,
    // Fixed latencies so a is always the fastest.
    probeExecution: async (endpoint) => {
      const probe = await probeExecution(endpoint, DEVNET_CHAIN_ID);
      return probe.isOk ? { ...probe, latencyMs: ++latency } : probe;
    },
    probeBeacon: (endpoint) => probeBeacon(endpoint, DEVNET_CHAIN_ID, null),
    now: () => nowMs,
  });
  await selector.probeAll();
  const states = fakes.map((fake) => fake.state);
  states.forEach((state) => {
    state.rpcCalls.splice(0);
    state.rpcParams.splice(0);
  });
  return {
    selector,
    states,
    endpoints,
    setNow: (ms: number) => (nowMs = ms),
  };
}

export const callsOf = (state: FakeGatewayState, method: string): number =>
  state.rpcCalls.filter((m) => m === method).length;
