import { beforeEach, describe, expect, it } from "vitest";
import {
  BACKOFF_INITIAL_MS,
  BACKOFF_MAX_MS,
  createEndpointSelector,
  GatewayState,
  MAX_HEAD_LAG_BLOCKS,
  type EndpointSelector,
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
const fail = (failure: ProbeFailure): ExecutionProbe => ({
  isOk: false,
  failure,
  reason: failure,
});
const BEACON_OK: BeaconProbe = { isOk: true };

/** Scripted gateways: each id has an execution and a beacon answer. */
function harness(ids: string[]) {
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

describe("endpoint selector", () => {
  describe("selection", () => {
    it("picks the healthy endpoint with the lowest latency", async () => {
      const h = harness(["gw1", "gw2", "gw3"]);
      h.execution.set("gw1", ok(1000, 90));
      h.execution.set("gw2", ok(1000, 15));
      h.execution.set("gw3", ok(1000, 40));

      await h.selector.probeAll();

      expect((await h.selector.executionEndpoint())?.id).toBe("gw2");
    });

    it("skips an endpoint more than 8 blocks behind the best head", async () => {
      const h = harness(["gw1", "gw2"]);
      h.execution.set("gw1", ok(1000 - MAX_HEAD_LAG_BLOCKS - 1, 5));
      h.execution.set("gw2", ok(1000, 50));

      await h.selector.probeAll();

      expect((await h.selector.executionEndpoint())?.id).toBe("gw2");
    });

    it("accepts an endpoint exactly 8 blocks behind", async () => {
      const h = harness(["gw1", "gw2"]);
      h.execution.set("gw1", ok(1000 - MAX_HEAD_LAG_BLOCKS, 5));
      h.execution.set("gw2", ok(1000, 50));

      await h.selector.probeAll();

      expect((await h.selector.executionEndpoint())?.id).toBe("gw1");
    });

    it("keeps the selected endpoint when a faster one appears", async () => {
      const h = harness(["gw1", "gw2"]);
      await h.selector.probeAll();
      expect((await h.selector.executionEndpoint())?.id).toBe("gw1");
      h.execution.set("gw2", ok(1000, 1));

      await h.selector.probeAll();

      expect((await h.selector.executionEndpoint())?.id).toBe("gw1");
    });

    it("runs the first probe round for a call that comes before it", async () => {
      const h = harness(["gw1", "gw2"]);

      expect((await h.selector.executionEndpoint())?.id).toBe("gw1");
      expect(h.probed.sort()).toEqual(["gw1", "gw2"]);
    });

    it("shares one probe round between callers that overlap", async () => {
      const h = harness(["gw1", "gw2"]);

      await Promise.all([
        h.selector.probeAll(),
        h.selector.executionEndpoint(),
        h.selector.beaconEndpoint(),
      ]);

      expect(h.probed.sort()).toEqual(["gw1", "gw2"]);
    });

    it("gives null when nothing is healthy", async () => {
      const h = harness(["gw1"]);
      h.execution.set("gw1", fail(ProbeFailure.NETWORK));

      await h.selector.probeAll();

      expect(await h.selector.executionEndpoint()).toBeNull();
    });
  });

  describe("failover", () => {
    let h: ReturnType<typeof harness>;
    let selector: EndpointSelector;

    beforeEach(async () => {
      h = harness(["gw1", "gw2"]);
      selector = h.selector;
      await selector.probeAll();
      await selector.executionEndpoint();
    });

    it("moves to the next healthy endpoint after a failed call", async () => {
      selector.reportExecutionFailure("gw1");

      expect((await selector.executionEndpoint())?.id).toBe("gw2");
    });

    it("runs the chain check on the new endpoint before the first call", async () => {
      h.probed.length = 0;
      selector.reportExecutionFailure("gw1");

      await selector.executionEndpoint();

      expect(h.probed).toEqual(["gw2"]);
    });

    it("refuses a new endpoint that fails the chain check on connect", async () => {
      h.execution.set("gw2", fail(ProbeFailure.CHAIN));
      selector.reportExecutionFailure("gw1");

      expect(await selector.executionEndpoint()).toBeNull();
      expect(selector.status().state).toBe(GatewayState.WRONG_CHAIN);
    });

    it("moves away when a probe finds the selected endpoint unhealthy", async () => {
      h.execution.set("gw1", fail(ProbeFailure.UNHEALTHY));

      await selector.probeAll();

      expect((await selector.executionEndpoint())?.id).toBe("gw2");
    });

    it("fails execution and beacon over separately", async () => {
      expect((await selector.beaconEndpoint())?.id).toBe("gw1");
      selector.reportExecutionFailure("gw1");

      expect((await selector.executionEndpoint())?.id).toBe("gw2");
      expect((await selector.beaconEndpoint())?.id).toBe("gw1");
    });

    it("never gives a beacon endpoint whose execution side failed the chain check", async () => {
      h.execution.set("gw1", fail(ProbeFailure.CHAIN));
      h.execution.set("gw2", fail(ProbeFailure.CHAIN));

      await selector.probeAll();

      expect(await selector.beaconEndpoint()).toBeNull();
    });
  });

  describe("backoff", () => {
    it("waits 30 s before probing a failed endpoint again", async () => {
      const h = harness(["gw1"]);
      h.execution.set("gw1", fail(ProbeFailure.NETWORK));
      await h.selector.probeAll();
      h.probed.length = 0;

      h.advance(BACKOFF_INITIAL_MS - 1);
      await h.selector.probeAll();
      expect(h.probed).toEqual([]);

      h.advance(1);
      await h.selector.probeAll();
      expect(h.probed).toEqual(["gw1"]);
    });

    it("doubles the wait up to 5 minutes", async () => {
      const h = harness(["gw1"]);
      h.execution.set("gw1", fail(ProbeFailure.NETWORK));
      const waits: number[] = [];
      await h.selector.probeAll();
      for (let round = 0; round < 6; round++) {
        let waited = 0;
        h.probed.length = 0;
        while (h.probed.length === 0) {
          h.advance(1_000);
          waited += 1_000;
          await h.selector.probeAll();
        }
        waits.push(waited);
      }

      expect(waits).toEqual([
        BACKOFF_INITIAL_MS,
        2 * BACKOFF_INITIAL_MS,
        4 * BACKOFF_INITIAL_MS,
        8 * BACKOFF_INITIAL_MS,
        BACKOFF_MAX_MS,
        BACKOFF_MAX_MS,
      ]);
    });

    it("forgets the backoff once the endpoint is healthy again", async () => {
      const h = harness(["gw1"]);
      h.execution.set("gw1", fail(ProbeFailure.NETWORK));
      await h.selector.probeAll();
      h.advance(BACKOFF_INITIAL_MS);
      h.execution.set("gw1", ok(1000, 5));
      await h.selector.probeAll();
      h.execution.set("gw1", fail(ProbeFailure.NETWORK));
      await h.selector.probeAll();
      h.probed.length = 0;

      h.advance(BACKOFF_INITIAL_MS);
      await h.selector.probeAll();

      expect(h.probed).toEqual(["gw1"]);
    });

    it("retry probes every endpoint at once, backoff or not", async () => {
      const h = harness(["gw1", "gw2"]);
      h.execution.set("gw1", fail(ProbeFailure.NETWORK));
      h.execution.set("gw2", fail(ProbeFailure.NETWORK));
      await h.selector.probeAll();
      h.probed.length = 0;

      await h.selector.retry();

      expect(h.probed.sort()).toEqual(["gw1", "gw2"]);
    });
  });

  describe("status (design 1.4)", () => {
    it("is connecting before the first probe round", () => {
      expect(harness(["gw1"]).selector.status().state).toBe(
        GatewayState.CONNECTING,
      );
    });

    it("is connected with the selected endpoint", async () => {
      const h = harness(["gw1"]);
      h.advance(5_000);
      await h.selector.probeAll();
      await h.selector.executionEndpoint();

      expect(h.selector.status()).toEqual({
        state: GatewayState.CONNECTED,
        endpointId: "gw1",
        lastOkAtMs: 5_000,
        mismatch: null,
      });
    });

    it("is unreachable when every endpoint fails at the network level and none ever answered", async () => {
      const h = harness(["gw1", "gw2"]);
      h.execution.set("gw1", fail(ProbeFailure.NETWORK));
      h.execution.set("gw2", fail(ProbeFailure.NETWORK));

      await h.selector.probeAll();

      expect(h.selector.status().state).toBe(GatewayState.UNREACHABLE);
    });

    it("is lost, with the last good time, when endpoints answered earlier", async () => {
      const h = harness(["gw1"]);
      h.advance(7_000);
      await h.selector.probeAll();
      h.execution.set("gw1", fail(ProbeFailure.NETWORK));
      h.advance(60_000);

      await h.selector.probeAll();

      expect(h.selector.status()).toEqual({
        state: GatewayState.LOST,
        endpointId: null,
        lastOkAtMs: 7_000,
        mismatch: null,
      });
    });

    it("is wrong-chain when endpoints answer but fail the chain checks", async () => {
      const h = harness(["gw1", "gw2"]);
      h.execution.set("gw1", fail(ProbeFailure.CHAIN));
      h.execution.set("gw2", fail(ProbeFailure.NETWORK));

      await h.selector.probeAll();

      expect(h.selector.status().state).toBe(GatewayState.WRONG_CHAIN);
    });

    it("records a successful call as the last good time", async () => {
      const h = harness(["gw1"]);
      await h.selector.probeAll();
      h.advance(9_000);

      h.selector.reportExecutionSuccess("gw1");

      expect(h.selector.status().lastOkAtMs).toBe(9_000);
    });

    it("tells listeners when the state changes", async () => {
      const h = harness(["gw1"]);
      const states: string[] = [];
      h.selector.onStatusChange((status) => states.push(status.state));
      await h.selector.probeAll();
      await h.selector.executionEndpoint();
      h.execution.set("gw1", fail(ProbeFailure.NETWORK));

      await h.selector.probeAll();

      expect(states).toEqual([GatewayState.CONNECTED, GatewayState.LOST]);
    });
  });
});
