import { app } from "electron";
import { join } from "path";
import { getActiveProfile } from "../../network/activeNetwork";

let GETH_NETWORK_ID =
  process.env.GETH_NETWORK_ID || String(getActiveProfile().chainId);

/** @returns The active network id, used as --networkid and the datadir leaf. */
export function getNetworkId(): string {
  return GETH_NETWORK_ID;
}

/**
 * Resolves the active chain id and records it as the authoritative network id
 * used for the geth spawn and the per-network folders: a positive
 * GETH_NETWORK_ID environment value (development and CI test chains), else
 * the active profile's chain id.
 * @returns {void}
 */
export function loadNetworkId(): void {
  const envNetworkId = Number(process.env.GETH_NETWORK_ID);
  GETH_NETWORK_ID = String(
    Number.isFinite(envNetworkId) && envNetworkId > 0
      ? envNetworkId
      : getActiveProfile().chainId,
  );
}
const DEFAULT_DATA_ROOT = join(app.getPath("userData"), "cointmu-chaindata");

let dataRoot = DEFAULT_DATA_ROOT;

/**
 * @returns The data root used when the user never moved it:
 *   <userData>/cointmu-chaindata.
 */
export function defaultDataRoot(): string {
  return DEFAULT_DATA_ROOT;
}

/**
 * Points geth at another data root (Settings → General → Move…). Only call
 * it while geth is stopped.
 * @param root - Absolute folder, or null for the default.
 */
export function setDataRoot(root: string | null): void {
  dataRoot = root ?? DEFAULT_DATA_ROOT;
}

/**
 * @returns The folder holding the geth datadir of every network, its PID
 *   file and (inside each datadir) the chaindata quarantine.
 */
export function resolveDataRoot(): string {
  return dataRoot;
}

/**
 * Resolves the absolute 1.x geth data directory for the active network:
 * <data root>/<networkId>. 2.0 runs geth in gethDataDir(); this one is the
 * 1.x chain data the app offers to delete (doc 1.5).
 * @returns {string} The absolute data directory path.
 */
export function resolveDataDir(): string {
  return join(dataRoot, GETH_NETWORK_ID);
}

/**
 * @returns `<userData>/node` (doc 2.3): the 2.0 node root, holding the binary
 *   cache, the geth and Nimbus data directories and their PID files.
 *   shortcut: not movable yet; phase 10 extends the chain data move to it.
 */
export function nodeRoot(): string {
  return join(app.getPath("userData"), "node");
}

/** @returns The 2.0 geth --datadir: `<node root>/geth` (doc 2.3). */
export function gethDataDir(): string {
  return join(nodeRoot(), "geth");
}
