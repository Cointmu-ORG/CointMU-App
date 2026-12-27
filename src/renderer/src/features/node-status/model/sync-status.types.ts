type SyncStatusKind = "no-peers" | "waiting" | "syncing" | "synced";

interface SyncStatus {
  status: SyncStatusKind;
  currentBlock: number | null;
  highestBlock: number | null;
  progressPercent: number | null;
  etaSeconds: number | null;
}

interface BlockSample {
  block: number;
  timestampMs: number;
}

/** State carried between polls for the rate window. */
interface SyncTracker {
  rateSamples: readonly BlockSample[];
}

interface EtaDuration {
  hours: number;
  minutes: number;
  seconds: number;
}

export type {
  SyncStatusKind,
  SyncStatus,
  BlockSample,
  SyncTracker,
  EtaDuration,
};
