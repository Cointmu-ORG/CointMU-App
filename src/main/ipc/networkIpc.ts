import { ipcMain } from "electron";
import { getActiveProfile } from "../network/activeNetwork";

/**
 * Registers the chain read for Settings > About. The app bundles no genesis
 * in 2.0 (N19), so it answers with the active profile's chain id; there is
 * no channel to switch chain ids.
 * @returns {void}
 */
export function registerNetworkHandlers(): void {
  ipcMain.handle("network:getGenesisConfig", () => ({
    config: { chainId: getActiveProfile().chainId },
  }));
}
