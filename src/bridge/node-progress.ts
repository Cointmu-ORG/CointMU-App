/** What one client of the full node does about its sync. */
export const ClientSyncState = {
  /** The client did not answer, or not with a usable answer. */
  UNREADABLE: "unreadable",
  /** geth has no sync target from Nimbus yet, or has not verified its head. */
  WAITING: "waiting",
  SYNCING: "syncing",
  SYNCED: "synced",
} as const;
export type ClientSyncState =
  (typeof ClientSyncState)[keyof typeof ClientSyncState];

export interface DownloadProgress {
  readonly client: "geth" | "nimbus";
  readonly receivedBytes: number;
  readonly totalBytes: number;
}

export interface GethSync {
  readonly state: ClientSyncState;
  /** 0-100 and the blocks behind it, only while syncing. */
  readonly percent: number | null;
  readonly currentBlock: number | null;
  readonly targetBlock: number | null;
  /** Null when unknown. */
  readonly peers: number | null;
  /** No progress for a while, although geth is behind. */
  readonly isStalled: boolean;
}

export interface NimbusSync {
  readonly state: ClientSyncState;
  /** Share of this run's largest gap that is closed, 0-100. */
  readonly percent: number | null;
  readonly slotsBehind: number | null;
  /** Null when unknown. */
  readonly peers: number | null;
  /** No progress for a while, although Nimbus is behind. */
  readonly isStalled: boolean;
}

export interface NodeSync {
  readonly geth: GethSync;
  readonly nimbus: NimbusSync;
}

/** What a full node is doing on its way to serving the app's reads. */
export type FullNodeProgress =
  | { readonly step: "preparing" }
  | {
      readonly step: "downloading";
      readonly download: DownloadProgress;
      readonly isStalled: boolean;
    }
  | {
      readonly step: "starting-geth" | "starting-nimbus";
      readonly isStalled: boolean;
    }
  /** sync is null until the first check after the start. */
  | { readonly step: "syncing"; readonly sync: NodeSync | null }
  | { readonly step: "ready" };
