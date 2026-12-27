import {
  ClientSyncState,
  type FullNodeProgress,
  type GethSync,
} from "@bridge/node-progress";
import {
  PERCENT_MAX,
  SECONDS_PER_HOUR,
  SECONDS_PER_MINUTE,
  SECONDS_TO_MS,
  SYNC_PERCENT_DECIMAL_FACTOR,
  SYNC_RATE_MIN_SAMPLES,
  SYNC_RATE_WINDOW_SAMPLES,
} from "../config/node-status.constants";
import type {
  BlockSample,
  EtaDuration,
  SyncStatus,
  SyncStatusKind,
  SyncTracker,
} from "./sync-status.types";

interface SyncStep {
  status: SyncStatus;
  tracker: SyncTracker;
}

const INITIAL_SYNC_TRACKER: SyncTracker = { rateSamples: [] };

/**
 * Builds a step with no progress figures and a cleared rate window.
 * @param status - The status to report.
 * @returns The status/tracker step.
 */
function idleStep(status: SyncStatusKind): SyncStep {
  return {
    status: {
      status,
      currentBlock: null,
      highestBlock: null,
      progressPercent: null,
      etaSeconds: null,
    },
    tracker: INITIAL_SYNC_TRACKER,
  };
}

/**
 * Computes the moving-average import rate across the sample window.
 * @param samples - Block samples, oldest first.
 * @returns Blocks per second, or null until the window is stable and moving.
 */
function computeBlockRate(samples: readonly BlockSample[]): number | null {
  if (samples.length < SYNC_RATE_MIN_SAMPLES) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const elapsedMs = last.timestampMs - first.timestampMs;
  if (elapsedMs <= 0) return null;
  const rate = ((last.block - first.block) / elapsedMs) * SECONDS_TO_MS;
  return rate > 0 ? rate : null;
}

/**
 * Appends a block sample to the window, restarting it if the head went
 * backwards (e.g. chaindata was reset) and dropping samples past the cap.
 * @param samples - The current window, oldest first.
 * @param next - The new sample.
 * @returns The updated window.
 */
function pushRateSample(
  samples: readonly BlockSample[],
  next: BlockSample,
): readonly BlockSample[] {
  const last = samples[samples.length - 1];
  // Main checks every 12 s, so several polls carry the same block.
  if (last?.block === next.block) return samples;
  if (last !== undefined && next.block < last.block) return [next];
  return [...samples, next].slice(-SYNC_RATE_WINDOW_SAMPLES);
}

/**
 * Derives the progress figures of a syncing geth.
 * @param geth - geth's line from main.
 * @param prev - The tracker from the previous poll.
 * @param timestampMs - When this poll was taken.
 * @returns The status/tracker step.
 */
function syncingStep(
  geth: GethSync,
  prev: SyncTracker,
  timestampMs: number,
): SyncStep {
  const currentBlock = geth.currentBlock ?? 0;
  const highestBlock = geth.targetBlock ?? 0;
  // Without a known target ahead of the head, a percentage is meaningless.
  if (highestBlock <= currentBlock) return idleStep("waiting");

  const rateSamples = pushRateSample(prev.rateSamples, {
    block: currentBlock,
    timestampMs,
  });
  const blocksPerSecond = geth.isStalled ? null : computeBlockRate(rateSamples);
  const rawPercent = (currentBlock / highestBlock) * PERCENT_MAX;

  return {
    status: {
      status: "syncing",
      currentBlock,
      highestBlock,
      progressPercent:
        Math.floor(rawPercent * SYNC_PERCENT_DECIMAL_FACTOR) /
        SYNC_PERCENT_DECIMAL_FACTOR,
      etaSeconds:
        blocksPerSecond === null
          ? null
          : Math.ceil((highestBlock - currentBlock) / blocksPerSecond),
    },
    tracker: { rateSamples },
  };
}

/**
 * Maps what main says about the local node into the card's sync status.
 * @param prev - The tracker from the previous poll.
 * @param progress - The full node's progress.
 * @param timestampMs - When this poll was taken.
 * @returns The derived status and the tracker to feed into the next poll.
 */
function deriveSyncStatus(
  prev: SyncTracker,
  progress: FullNodeProgress,
  timestampMs: number,
): SyncStep {
  if (progress.step === "ready") return idleStep("synced");
  if (progress.step !== "syncing" || progress.sync === null) {
    return idleStep("waiting");
  }
  const { geth } = progress.sync;
  if (geth.peers === 0) return idleStep("no-peers");
  return geth.state === ClientSyncState.SYNCING
    ? syncingStep(geth, prev, timestampMs)
    : idleStep("waiting");
}

/**
 * Rounds an ETA so the displayed text stays steady between polls: under a
 * minute it keeps seconds, otherwise it rounds to whole minutes (and splits
 * out hours) with no seconds.
 * @param etaSeconds - The raw ETA in seconds.
 * @returns The rounded duration parts.
 */
function toEtaDuration(etaSeconds: number): EtaDuration {
  if (etaSeconds < SECONDS_PER_MINUTE) {
    return { hours: 0, minutes: 0, seconds: Math.ceil(etaSeconds) };
  }
  const totalMinutes = Math.round(etaSeconds / SECONDS_PER_MINUTE);
  const minutesPerHour = SECONDS_PER_HOUR / SECONDS_PER_MINUTE;
  return {
    hours: Math.floor(totalMinutes / minutesPerHour),
    minutes: totalMinutes % minutesPerHour,
    seconds: 0,
  };
}

export {
  INITIAL_SYNC_TRACKER,
  deriveSyncStatus,
  computeBlockRate,
  toEtaDuration,
};
export type { SyncStep };
