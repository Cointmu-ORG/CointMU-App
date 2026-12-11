import { describe, expect, it } from "vitest";
import { MAX_HEAD_LAG_BLOCKS } from "./endpointSelector";
import { fail, harness, ok } from "./endpointSelector.fixtures";
import { ProbeFailure } from "./gatewayProbe";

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
});
