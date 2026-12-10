import { describe, expect, it } from "vitest";
import { GatewayState } from "./endpointSelector";
import { fail, harness } from "./endpointSelector.fixtures";
import { ProbeFailure } from "./gatewayProbe";

describe("endpoint selector", () => {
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
