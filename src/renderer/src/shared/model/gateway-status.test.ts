import { describe, expect, it } from "vitest";
import { GatewayState, type GatewayStatus } from "@bridge/types";
import { isStaleStatus, writeBlockKeyOf } from "./gateway-status";

const status = (state: GatewayState): GatewayStatus => ({
  state,
  endpointId: null,
  lastOkAtMs: 1_000,
  mismatch: null,
  head: null,
});

describe("writeBlockKeyOf", () => {
  it("never blocks a session on the local node", () => {
    expect(writeBlockKeyOf(null)).toBeNull();
  });

  it("allows writes while a gateway is connected", () => {
    expect(writeBlockKeyOf(status(GatewayState.CONNECTED))).toBeNull();
  });

  it.each([
    [GatewayState.CONNECTING, "node:gateway.writeBlocked.connecting"],
    [GatewayState.UNREACHABLE, "node:gateway.writeBlocked.unreachable"],
    [GatewayState.LOST, "node:gateway.writeBlocked.lost"],
    [GatewayState.WRONG_CHAIN, "node:gateway.writeBlocked.wrong-chain"],
  ])("blocks writes while %s, with the reason %s", (state, key) => {
    expect(writeBlockKeyOf(status(state))).toBe(key);
  });
});

describe("isStaleStatus", () => {
  it.each([
    [null, false],
    [status(GatewayState.CONNECTED), false],
    [status(GatewayState.CONNECTING), false],
    [status(GatewayState.UNREACHABLE), true],
    [status(GatewayState.LOST), true],
    [status(GatewayState.WRONG_CHAIN), true],
  ])("marks balances stale for %j: %s", (value, expected) => {
    expect(isStaleStatus(value)).toBe(expected);
  });
});
