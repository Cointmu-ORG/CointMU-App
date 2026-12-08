import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

import { ipcMain } from "electron";
import { GATEWAY_CHANNELS } from "../../bridge/ipc-channels";
import { GatewayState, type GatewayStatus } from "../../bridge/types";
import { registerGatewayHandlers, type StatusSelector } from "./gatewayIpc";

const CONNECTED: GatewayStatus = {
  state: GatewayState.CONNECTED,
  endpointId: "gw-1",
  lastOkAtMs: 1_000,
  mismatch: null,
};

function handlerFor(channel: string): (...args: unknown[]) => unknown {
  const call = vi
    .mocked(ipcMain.handle)
    .mock.calls.find(([name]) => name === channel);
  if (call === undefined) throw new Error(`${channel} not registered`);
  return call[1] as (...args: unknown[]) => unknown;
}

function fakeSelector(): StatusSelector {
  return {
    status: vi.fn(() => CONNECTED),
    retry: vi.fn(async () => undefined),
  };
}

describe("registerGatewayHandlers", () => {
  beforeEach(() => vi.mocked(ipcMain.handle).mockClear());

  it("answers null in a local-node session", async () => {
    registerGatewayHandlers(() => null);

    expect(await handlerFor(GATEWAY_CHANNELS.GET_STATUS)()).toBeNull();
    expect(await handlerFor(GATEWAY_CHANNELS.RETRY)()).toBeNull();
  });

  it("answers the selector's status in a gateway session", async () => {
    registerGatewayHandlers(() => fakeSelector());

    expect(await handlerFor(GATEWAY_CHANNELS.GET_STATUS)()).toEqual(CONNECTED);
  });

  it("retries every gateway, then answers the new status", async () => {
    const selector = fakeSelector();
    registerGatewayHandlers(() => selector);

    expect(await handlerFor(GATEWAY_CHANNELS.RETRY)()).toEqual(CONNECTED);
    expect(selector.retry).toHaveBeenCalledTimes(1);
  });
});
