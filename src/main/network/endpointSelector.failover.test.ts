import { beforeEach, describe, expect, it } from "vitest";
import { GatewayState, type EndpointSelector } from "./endpointSelector";
import { fail, harness } from "./endpointSelector.fixtures";
import { ProbeFailure } from "./gatewayProbe";

describe("endpoint selector", () => {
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
});
