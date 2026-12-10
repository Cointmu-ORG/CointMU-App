// Test-only: scripted gateways for the endpoint selector tests.

import { createEndpointSelector } from "./endpointSelector";
import type { RoutedEndpoint } from "./gatewayHttp";
import type { BeaconProbe, ExecutionProbe, ProbeFailure } from "./gatewayProbe";

const unusedFetch: typeof fetch = () => Promise.reject(new Error("unused"));
const endpoint = (id: string): RoutedEndpoint => ({
  id,
  rpcUrl: `https://${id}.test:8545`,
  beaconUrl: `https://${id}.test:5052`,
  fetch: unusedFetch,
});
export const ok = (head: number, latencyMs: number): ExecutionProbe => ({
  isOk: true,
  head,
  latencyMs,
});
export const fail = (failure: ProbeFailure): ExecutionProbe => ({
  isOk: false,
  failure,
  reason: failure,
});
const BEACON_OK: BeaconProbe = { isOk: true };

/** Scripted gateways: each id has an execution and a beacon answer. */
export function harness(ids: string[]) {
  const execution = new Map<string, ExecutionProbe>();
  const beacon = new Map<string, BeaconProbe>();
  const probed: string[] = [];
  let nowMs = 0;
  ids.forEach((id, index) => {
    execution.set(id, ok(1000, 10 * (index + 1)));
    beacon.set(id, BEACON_OK);
  });
  const selector = createEndpointSelector({
    endpoints: ids.map(endpoint),
    probeExecution: (target) => {
      probed.push(target.id);
      return Promise.resolve(execution.get(target.id) as ExecutionProbe);
    },
    probeBeacon: (target) =>
      Promise.resolve(beacon.get(target.id) as BeaconProbe),
    now: () => nowMs,
  });
  return {
    selector,
    execution,
    beacon,
    probed,
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}
