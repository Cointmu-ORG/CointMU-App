import { ipcMain } from "electron";
import { detectedTokenMeta } from "../tokens/detectedTokens";
import {
  fetchNetworkInsights,
  scanWalletActivity,
} from "../wallet/activityScanner";

/**
 * Registers the wallet activity and network insight reads.
 * @param getRpcPort - Returns the current geth HTTP port.
 */
export function registerActivityHandlers(getRpcPort: () => number): void {
  ipcMain.handle("wallet:getActivity", (_event, addresses: string[]) =>
    scanWalletActivity(getRpcPort(), addresses, detectedTokenMeta),
  );
  ipcMain.handle("network:getInsights", () =>
    fetchNetworkInsights(getRpcPort()),
  );
}
