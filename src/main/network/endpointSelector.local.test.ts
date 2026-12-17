import { beforeEach, describe, expect, it } from "vitest";
import { CrossCheckKind } from "../../bridge/types";
import type { EndpointSelector } from "./endpointSelector";
import { harness } from "./endpointSelector.fixtures";
import type { RoutedEndpoint } from "./gatewayHttp";

const LOCAL: RoutedEndpoint = {
  id: "local",
  rpcUrl: "http://127.0.0.1:8545",
  beaconUrl: "http://127.0.0.1:5052",
  fetch: () => Promise.reject(new Error("unused")),
};

describe("endpoint selector with the local node (C2)", () => {
  let selector: EndpointSelector;

  beforeEach(async () => {
    selector = harness(["gw1", "gw2"]).selector;
    await selector.probeAll();
  });

  it("prefers the local node once caught up", async () => {
    selector.setLocalEndpoint(LOCAL);

    expect((await selector.executionEndpoint())?.id).toBe("local");
    expect((await selector.beaconEndpoint())?.id).toBe("local");
  });

  it("cross-checks the local node against the fastest gateway", async () => {
    selector.setLocalEndpoint(LOCAL);

    const pair = await selector.executionPair();

    expect(pair?.primary.id).toBe("local");
    expect(pair?.secondary?.id).toBe("gw1");
  });

  it("falls back to the gateways when the local node stops", async () => {
    selector.setLocalEndpoint(LOCAL);

    selector.setLocalEndpoint(null);

    expect((await selector.executionEndpoint())?.id).toBe("gw1");
  });

  it("still names the fastest beacon gateway while the local node is preferred", () => {
    selector.setLocalEndpoint(LOCAL);

    expect(selector.beaconGateway()?.id).toBe("gw1");
  });

  it("pairs two beacon gateways without the local node (minor 7)", async () => {
    selector.setLocalEndpoint(LOCAL);

    const pair = await selector.beaconGatewayPair();

    expect(pair?.primary.id).toBe("gw1");
    expect(pair?.secondary?.id).toBe("gw2");
  });

  it("drops the local node after a failed call", async () => {
    selector.setLocalEndpoint(LOCAL);

    selector.reportExecutionFailure("local");

    expect((await selector.executionEndpoint())?.id).toBe("gw1");
  });

  it("keeps a local node that failed a cross-check out until dismissed", async () => {
    selector.setLocalEndpoint(LOCAL);
    selector.reportMismatch({
      kind: CrossCheckKind.FINALIZED_BLOCK,
      selectedId: "local",
      otherId: "gw1",
      selectedValue: "0x1",
      otherValue: "0x2",
    });

    selector.setLocalEndpoint(LOCAL);

    expect((await selector.executionEndpoint())?.id).toBe("gw1");
    selector.dismissMismatch();
    selector.setLocalEndpoint(LOCAL);
    expect((await selector.executionEndpoint())?.id).toBe("local");
  });
});
