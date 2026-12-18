import { ipcMain } from "electron";
import { detectedTokenMeta } from "../tokens/detectedTokens";
import {
  fetchNetworkInsights,
  scanWalletActivity,
} from "../wallet/activityScanner";

/** Registers the wallet history and the explorer's network insights. */
export function registerActivityHandlers(): void {
  ipcMain.handle("wallet:getActivity", (_, addresses: string[]) =>
    scanWalletActivity(addresses, detectedTokenMeta),
  );
  ipcMain.handle("network:getInsights", () => fetchNetworkInsights());
}
