import { ipcMain, type BrowserWindow } from "electron";
import { SERVER_CHANNELS } from "../../bridge/ipc-channels";
import { getServerRpc } from "../serverRpc/serverRpc";

/**
 * Lets the renderer ask whether the CointMU servers answer, and pushes every
 * change, so the wallet can show the "can't reach the servers" state.
 * @param win - The main window.
 */
export function registerServerHandlers(win: BrowserWindow): void {
  const client = getServerRpc();
  ipcMain.handle(SERVER_CHANNELS.GET_REACHABILITY, () => client.reachability());
  client.onReachabilityChange((state) => {
    if (!win.isDestroyed()) {
      win.webContents.send(SERVER_CHANNELS.REACHABILITY, state);
    }
  });
}
