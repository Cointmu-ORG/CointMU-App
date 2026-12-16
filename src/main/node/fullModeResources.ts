import type { ResourceCheck, ResourceShortfall } from "../../bridge/types";
import { closestExisting } from "../geth/process/chainDataCopy";

const GIB = 1024 ** 3;
// shortcut: interim minimums (R18); phase 19 measures the real CointMU numbers.
export const MIN_FREE_DISK_BYTES = 20 * GIB;
/** 7.5, not 8: an "8 GB" laptop usually reports about 7.6–7.8 GiB (Q4). */
export const MIN_TOTAL_RAM_BYTES = 7.5 * GIB;

export interface ResourceCheckOptions {
  /** `<userData>/node`; may not exist yet. */
  readonly nodeRoot: string;
  /** node:fs/promises statfs, or a fake in tests. */
  readonly statfs: (
    path: string,
  ) => Promise<{ readonly bavail: number; readonly bsize: number }>;
  /** os.totalmem(). */
  readonly totalMemBytes: number;
}

/**
 * Whether this machine can run full mode (R18): free disk on the node/
 * volume and total RAM against the interim minimums.
 * @param opts - See ResourceCheckOptions.
 * @returns The measured values and what falls short.
 */
export async function checkFullModeResources(
  opts: ResourceCheckOptions,
): Promise<ResourceCheck> {
  const stats = await opts.statfs(await closestExisting(opts.nodeRoot));
  const freeDiskBytes = stats.bavail * stats.bsize;
  const shortfall: ResourceShortfall[] = [];
  if (freeDiskBytes < MIN_FREE_DISK_BYTES) shortfall.push("disk");
  if (opts.totalMemBytes < MIN_TOTAL_RAM_BYTES) shortfall.push("ram");
  return {
    isEnough: shortfall.length === 0,
    freeDiskBytes,
    totalRamBytes: opts.totalMemBytes,
    shortfall,
  };
}
