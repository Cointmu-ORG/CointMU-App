import type { DagInfo, LegacyChainDataInfo } from "@bridge/types";
import { clearLocalCaches } from "@/shared/lib";

/**
 * Clears every rebuildable cache: main's (explorer index, token/NFT scan
 * state, NFT media, Electron HTTP/code caches), then the renderer's
 * in-memory activity cache.
 */
export async function clearAllCaches(): Promise<void> {
  await window.api.maintenance.clearCache();
  clearLocalCaches();
}

/** @returns The DAG size and whether geth mines. */
export function getDagInfo(): Promise<DagInfo> {
  return window.api.maintenance.getDagInfo();
}

/** Asks main to delete the DAG files 1.x mining left. */
export function deleteDag(): Promise<void> {
  return window.api.maintenance.deleteDag();
}

/** @returns The size of the chain data a 1.x geth left (N18). */
export function getLegacyChainDataInfo(): Promise<LegacyChainDataInfo> {
  return window.api.maintenance.getLegacyChainDataInfo();
}

/** Asks main to delete 1.x's chain data; the keystore stays. */
export function deleteLegacyChainData(): Promise<void> {
  return window.api.maintenance.deleteLegacyChainData();
}
