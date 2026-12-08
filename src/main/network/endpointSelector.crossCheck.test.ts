import { describe, expect, it } from "vitest";
import { CrossCheckKind } from "../../bridge/types";
import {
  BACKOFF_MAX_MS,
  createEndpointSelector,
  MAX_HEAD_LAG_BLOCKS,
} from "./endpointSelector";
import type { RoutedEndpoint } from "./gatewayHttp";
import {
  ProbeFailure,
  type BeaconProbe,
  type ExecutionProbe,
} from "./gatewayProbe";

const unusedFetch: typeof fetch = () => Promise.reject(new Error("unused"));
const endpoint = (id: string): RoutedEndpoint => ({
  id,
  rpcUrl: `https://${id}.test:8545`,
  beaconUrl: `https://${id}.test:5052`,
  fetch: unusedFetch,
});
const ok = (head: number, latencyMs: number): ExecutionProbe => ({
  isOk: true,
  head,
  latencyMs,
});
const BEACON_FAILED: BeaconProbe = {
  isOk: false,
  failure: ProbeFailure.UNHEALTHY,
  reason: "syncing",
};

/** Gateways a, b, c… with latency 10, 20, 30… ms, all healthy. */
function harness(ids: string[]) {
  const execution = new Map<string, ExecutionProbe>();
  const beacon = new Map<string, BeaconProbe>();
  let nowMs = 4_000;
  ids.forEach((id, index) => {
    execution.set(id, ok(1000, 10 * (index + 1)));
    beacon.set(id, { isOk: true });
  });
  const selector = createEndpointSelector({
    endpoints: ids.map(endpoint),
    probeExecution: (target) =>
      Promise.resolve(execution.get(target.id) as ExecutionProbe),
    probeBeacon: (target) =>
      Promise.resolve(beacon.get(target.id) as BeaconProbe),
    now: () => nowMs,
  });
  const advance = (ms: number) => {
    nowMs += ms;
  };
  return { selector, execution, beacon, advance };
}

const ids = (
  pair: { primary: RoutedEndpoint; secondary: RoutedEndpoint | null } | null,
) =>
  pair === null
    ? null
    : { primary: pair.primary.id, secondary: pair.secondary?.id ?? null };

const NONCE_MISMATCH = {
  kind: CrossCheckKind.NONCE,
  selectedId: "a",
  otherId: "b",
  selectedValue: "3",
  otherValue: "4",
};

describe("endpoint selector cross-check pairs", () => {
  it("pairs the selected endpoint with the next fastest healthy one", async () => {
    const h = harness(["a", "b", "c"]);

    expect(ids(await h.selector.executionPair())).toEqual({
      primary: "a",
      secondary: "b",
    });
  });

  it("never pairs with an endpoint that lags too far behind", async () => {
    const h = harness(["a", "b", "c"]);
    h.execution.set("b", ok(1000 - MAX_HEAD_LAG_BLOCKS - 1, 20));

    expect(ids(await h.selector.executionPair())).toEqual({
      primary: "a",
      secondary: "c",
    });
  });

  it("has no secondary with one healthy endpoint", async () => {
    const h = harness(["a"]);

    expect(ids(await h.selector.executionPair())).toEqual({
      primary: "a",
      secondary: null,
    });
  });

  it("has no pair when no endpoint is healthy", async () => {
    const h = harness(["a"]);
    h.execution.set("a", {
      isOk: false,
      failure: ProbeFailure.NETWORK,
      reason: "down",
    });

    expect(await h.selector.executionPair()).toBeNull();
  });

  it("pairs beacon endpoints only among those whose beacon probe passed", async () => {
    const h = harness(["a", "b", "c"]);
    h.beacon.set("b", BEACON_FAILED);

    expect(ids(await h.selector.beaconPair())).toEqual({
      primary: "a",
      secondary: "c",
    });
  });
});

describe("endpoint selector mismatch", () => {
  it("records the mismatch, switches away and tells the listeners", async () => {
    const h = harness(["a", "b", "c"]);
    await h.selector.probeAll();
    const heard: unknown[] = [];
    h.selector.onStatusChange((status) => heard.push(status));

    h.selector.reportMismatch(NONCE_MISMATCH);

    expect(h.selector.status().mismatch).toEqual({
      ...NONCE_MISMATCH,
      atMs: 4_000,
    });
    expect(ids(await h.selector.executionPair())).toEqual({
      primary: "b",
      secondary: "c",
    });
    expect(h.selector.status().endpointId).toBe("b");
    expect(heard.length).toBeGreaterThan(0);
  });

  it("leaves no secondary after a mismatch between two endpoints", async () => {
    const h = harness(["a", "b"]);
    await h.selector.probeAll();

    h.selector.reportMismatch(NONCE_MISMATCH);

    expect(ids(await h.selector.executionPair())).toEqual({
      primary: "b",
      secondary: null,
    });
  });

  it("moves beacon reads off an endpoint with a checkpoint mismatch", async () => {
    const h = harness(["a", "b"]);
    await h.selector.probeAll();
    expect((await h.selector.beaconEndpoint())?.id).toBe("a");

    h.selector.reportMismatch({
      ...NONCE_MISMATCH,
      kind: CrossCheckKind.FINALITY_CHECKPOINT,
    });

    expect((await h.selector.beaconPair())?.primary.id).toBe("b");
  });

  it("keeps a mismatched endpoint out of pairs until the mismatch is dismissed", async () => {
    const h = harness(["a", "b"]);
    await h.selector.probeAll();
    h.selector.reportMismatch(NONCE_MISMATCH);
    h.advance(BACKOFF_MAX_MS);

    await h.selector.probeAll();

    expect(ids(await h.selector.executionPair())).toEqual({
      primary: "b",
      secondary: null,
    });
    expect((await h.selector.beaconPair())?.secondary).toBeNull();

    h.selector.dismissMismatch();
    h.advance(BACKOFF_MAX_MS);
    await h.selector.probeAll();

    expect(ids(await h.selector.executionPair())).toEqual({
      primary: "b",
      secondary: "a",
    });
  });

  it("clears the mismatch on dismiss and tells the listeners", async () => {
    const h = harness(["a", "b"]);
    await h.selector.probeAll();
    h.selector.reportMismatch(NONCE_MISMATCH);
    const heard: unknown[] = [];
    h.selector.onStatusChange((status) => heard.push(status));

    h.selector.dismissMismatch();

    expect(h.selector.status().mismatch).toBeNull();
    expect(heard).toHaveLength(1);
  });
});
