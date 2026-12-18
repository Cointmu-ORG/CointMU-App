import { beforeEach, describe, expect, it, vi } from "vitest";
import { ipcMain } from "electron";
import {
  fetchNetworkInsights,
  scanWalletActivity,
} from "../wallet/activityScanner";
import { detectedTokenMeta } from "../tokens/detectedTokens";
import { registerActivityHandlers } from "./activityIpc";

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));
vi.mock("../tokens/detectedTokens", () => ({ detectedTokenMeta: vi.fn() }));
vi.mock("../wallet/activityScanner", () => ({
  scanWalletActivity: vi.fn(async () => ["activity"]),
  fetchNetworkInsights: vi.fn(async () => "insights"),
}));

const WALLET = "0x1111111111111111111111111111111111111111";

describe("registerActivityHandlers", () => {
  const handlerOf = (channel: string) =>
    vi
      .mocked(ipcMain.handle)
      .mock.calls.find(([name]) => name === channel)?.[1];

  beforeEach(() => {
    vi.mocked(ipcMain.handle).mockClear();
    registerActivityHandlers();
  });

  it("answers the wallet history with detected token names", async () => {
    const event = {} as Electron.IpcMainInvokeEvent;

    expect(await handlerOf("wallet:getActivity")?.(event, [WALLET])).toEqual([
      "activity",
    ]);
    expect(scanWalletActivity).toHaveBeenCalledWith(
      [WALLET],
      detectedTokenMeta,
    );
  });

  it("answers the explorer's network insights", async () => {
    const event = {} as Electron.IpcMainInvokeEvent;

    expect(await handlerOf("network:getInsights")?.(event)).toBe("insights");
    expect(fetchNetworkInsights).toHaveBeenCalledTimes(1);
  });
});
