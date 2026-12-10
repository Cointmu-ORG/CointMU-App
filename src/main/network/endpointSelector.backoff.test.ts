import { describe, expect, it } from "vitest";
import { BACKOFF_INITIAL_MS, BACKOFF_MAX_MS } from "./endpointSelector";
import { fail, harness, ok } from "./endpointSelector.fixtures";
import { ProbeFailure } from "./gatewayProbe";

describe("endpoint selector", () => {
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
});
