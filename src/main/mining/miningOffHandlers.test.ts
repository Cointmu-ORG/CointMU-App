import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  powerMonitor: {
    isOnBatteryPower: () => false,
    getSystemIdleTime: () => 0,
    on: vi.fn(),
  },
  Notification: { isSupported: () => false },
}));

import { ipcMain } from "electron";
import { MiningAutoStartPhase, MiningPowerStatus } from "../../bridge/types";
import type { AppStore } from "../store/appStore";
import { MiningController } from "./miningController";
import {
  MINING_OFF_HANDLERS,
  registerMiningOffHandlers,
} from "./miningOffHandlers";

function registeredChannels(): string[] {
  return vi
    .mocked(ipcMain.handle)
    .mock.calls.map(([channel]) => channel)
    .sort();
}

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
  vi.useRealTimers();
});

describe("mining stand-ins for devnet mode", () => {
  it("cover every channel the mining controller registers", () => {
    const store = { get: vi.fn(), set: vi.fn(), onDidChange: vi.fn() };
    new MiningController(8585, store as unknown as AppStore);
    const controllerChannels = registeredChannels();
    vi.mocked(ipcMain.handle).mockClear();

    registerMiningOffHandlers();

    expect(registeredChannels()).toEqual(controllerChannels);
  });

  it("report mining as off", () => {
    expect(MINING_OFF_HANDLERS["mining:getStats"]()).toMatchObject({
      isMining: false,
      hashrate: 0,
    });
    expect(MINING_OFF_HANDLERS["mining:getPowerStatus"]()).toBe(
      MiningPowerStatus.STOPPED,
    );
    expect(MINING_OFF_HANDLERS["mining:getAutoStart"]()).toEqual({
      phase: MiningAutoStartPhase.DONE,
      startsAt: null,
    });
  });

  it.each(["mining:toggle", "mining:setThreads", "mining:setPoolAddress"])(
    "refuse %s",
    (channel) => {
      expect(() => MINING_OFF_HANDLERS[channel]()).toThrow(
        "Mining is off in devnet mode",
      );
    },
  );
});
