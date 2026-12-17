import { describe, expect, it, vi } from "vitest";
import { ipcMain, type BrowserWindow } from "electron";
import { ServerRpcClient } from "../serverRpc/serverRpcClient";
import { registerServerHandlers } from "./serverIpc";

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

const holder = vi.hoisted(() => ({ client: null as ServerRpcClient | null }));
vi.mock("../serverRpc/serverRpc", () => ({
  getServerRpc: () => holder.client,
}));
const client = new ServerRpcClient([]);
holder.client = client;

describe("registerServerHandlers", () => {
  it("answers the current reachability and pushes every change to the window", async () => {
    const send = vi.fn();
    const win = {
      isDestroyed: () => false,
      webContents: { send },
    } as unknown as BrowserWindow;
    registerServerHandlers(win);
    const [[channel, handler]] = vi.mocked(ipcMain.handle).mock.calls;

    await client.call("eth_blockNumber", []);

    expect(channel).toBe("server:get-reachability");
    expect(handler({} as Electron.IpcMainInvokeEvent)).toBe("unreachable");
    expect(send).toHaveBeenCalledWith("server:reachability", "unreachable");
  });
});
