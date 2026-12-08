import { BrowserWindow, ipcMain } from "electron";
import { isAddress } from "ethers";
import { GATEWAY_CHANNELS } from "../../bridge/ipc-channels";
import type { AccountCrossCheck, GatewayStatus } from "../../bridge/types";
import {
  crossCheckAccount,
  type AccountSelector,
} from "../network/accountCrossCheck";
import type { EndpointSelector } from "../network/endpointSelector";

export type StatusSelector = Pick<
  EndpointSelector,
  "status" | "retry" | "dismissMismatch"
> &
  AccountSelector;

/**
 * Registers the gateway status read, the banner's Retry and Dismiss, and
 * the account check before a send. Each answers null in a session that
 * runs on the local node.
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
  ipcMain.handle(
    GATEWAY_CHANNELS.CROSS_CHECK_ACCOUNT,
    async (_event, address: unknown): Promise<AccountCrossCheck | null> => {
      if (typeof address !== "string" || !isAddress(address)) {
        throw new Error("invalid address");
      }
      const selector = getSelector();
      return selector === null ? null : crossCheckAccount(selector, address);
    },
  );
  ipcMain.handle(GATEWAY_CHANNELS.DISMISS_MISMATCH, (): void => {
    getSelector()?.dismissMismatch();
  });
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
