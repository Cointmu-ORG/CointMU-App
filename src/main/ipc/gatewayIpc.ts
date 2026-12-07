import { BrowserWindow, ipcMain } from "electron";
import { GATEWAY_CHANNELS } from "../../bridge/ipc-channels";
import type { GatewayStatus } from "../../bridge/types";
import type { EndpointSelector } from "../network/endpointSelector";

export type StatusSelector = Pick<EndpointSelector, "status" | "retry">;

/**
 * Registers the gateway status read and the banner's Retry. Both answer
 * null in a session that runs on the local node.
 * @param getSelector - The session's selector, or null.
 */
export function registerGatewayHandlers(
  getSelector: () => StatusSelector | null,
): void {
  ipcMain.handle(
    GATEWAY_CHANNELS.GET_STATUS,
    (): GatewayStatus | null => getSelector()?.status() ?? null,
  );
  ipcMain.handle(
    GATEWAY_CHANNELS.RETRY,
    async (): Promise<GatewayStatus | null> => {
      const selector = getSelector();
      if (selector === null) return null;
      await selector.retry();
      return selector.status();
    },
  );
}

/**
 * Sends every status change to every window, for the banner.
 * @param selector - The session's selector.
 * @returns Stops the broadcast.
 */
export function broadcastGatewayStatus(
  selector: Pick<EndpointSelector, "onStatusChange">,
): () => void {
  return selector.onStatusChange((status) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed())
        win.webContents.send(GATEWAY_CHANNELS.STATUS, status);
    }
  });
}
