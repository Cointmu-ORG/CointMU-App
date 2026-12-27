import {
  ClientSyncState,
  type DownloadProgress,
  type FullNodeProgress,
  type NodeSync,
} from "../../bridge/node-progress";
import { STALL_WINDOW_MS } from "../geth/recovery/syncStallWatchdog";
import {
  isNodeReady,
  readGeth,
  readNimbus,
  type LocalNodeSample,
} from "./nodeSyncView";

/**
 * How long a download or a start step may stand still. The downloader drops a
 * silent connection after 30 s and tries again; one retry is no stall.
 */
const STEP_STALL_MS = 60_000;

export type StartStep =
  "preparing" | "starting-geth" | "starting-nimbus" | "syncing";

/** Remembers when a value last changed. */
function createStallClock(now: () => number, windowMs: number) {
  let lastKey: string | null = null;
  let changedAtMs = now();
  return {
    /** @param key - Null while there is nothing to wait for. */
    note(key: string | null): void {
      if (key !== null && key === lastKey) return;
      lastKey = key;
      changedAtMs = now();
    },
    isStalled: (): boolean =>
      lastKey !== null && now() - changedAtMs >= windowMs,
  };
}

type State =
  | { readonly step: StartStep }
  | { readonly step: "downloading"; readonly download: DownloadProgress }
  | { readonly step: "ready" };

type SyncLines = {
  readonly geth: Omit<NodeSync["geth"], "isStalled">;
  readonly nimbus: Omit<NodeSync["nimbus"], "isStalled">;
};

/**
 * What the full node does on its way to serving reads (#260). It only
 * records: nothing here starts, stops or decides anything.
 * @param now - The clock, in ms.
 * @returns The writers, and `read` for Settings.
 */
export function createFullNodeProgress(now: () => number) {
  let state: State | null = null;
  let lines: SyncLines | null = null;
  let lastSample: LocalNodeSample | null = null;
  let largestGap = 0;
  const stepClock = createStallClock(now, STEP_STALL_MS);
  const gethClock = createStallClock(now, STALL_WINDOW_MS);
  const nimbusClock = createStallClock(now, STALL_WINDOW_MS);

  const resetSync = (): void => {
    lines = null;
    largestGap = 0;
    gethClock.note(null);
    nimbusClock.note(null);
  };

  return {
    enter(step: StartStep): void {
      state = { step };
      stepClock.note(step);
      lastSample = null;
      resetSync();
    },
    /** Late chunks of a start that ended or moved on are ignored. */
    download(download: DownloadProgress): void {
      if (state?.step !== "preparing" && state?.step !== "downloading") return;
      // Checking and unpacking follow: no more data is due.
      const isComplete = download.receivedBytes >= download.totalBytes;
      state = isComplete
        ? { step: "preparing" }
        : { step: "downloading", download };
      stepClock.note(`${download.client} ${download.receivedBytes}`);
    },
    /** One local check; ignored while the node is not up (a restart). */
    sample(sample: LocalNodeSample): void {
      if (state?.step !== "syncing" && state?.step !== "ready") return;
      lastSample = sample;
      if (isNodeReady(sample)) {
        state = { step: "ready" };
        resetSync();
        return;
      }
      state = { step: "syncing" };
      const geth = readGeth(sample);
      const nimbus = readNimbus(sample, largestGap);
      largestGap = Math.max(largestGap, nimbus.view.slotsBehind ?? 0);
      // One failed read says nothing about progress, so the clock runs on.
      if (geth.view.state !== ClientSyncState.UNREADABLE) {
        gethClock.note(geth.progressKey);
      }
      if (nimbus.view.state !== ClientSyncState.UNREADABLE) {
        nimbusClock.note(nimbus.progressKey);
      }
      lines = { geth: geth.view, nimbus: nimbus.view };
    },
    /** The start failed or full mode ended. */
    clear(): void {
      state = null;
      lastSample = null;
      resetSync();
    },
    /** The last local check of the running node; null before the first one. */
    lastSample: (): LocalNodeSample | null => lastSample,
    read(): FullNodeProgress | null {
      if (state === null) return null;
      switch (state.step) {
        case "preparing":
        case "ready":
          return { step: state.step };
        case "downloading":
          return { ...state, isStalled: stepClock.isStalled() };
        case "starting-geth":
        case "starting-nimbus":
          return { step: state.step, isStalled: stepClock.isStalled() };
        case "syncing":
          return {
            step: "syncing",
            sync: lines && {
              geth: {
                ...lines.geth,
                isStalled: isStalled(lines.geth, gethClock),
              },
              nimbus: {
                ...lines.nimbus,
                isStalled: isStalled(lines.nimbus, nimbusClock),
              },
            },
          };
      }
    },
  };
}

/** The clock of an unreadable client runs on, but it may well be moving. */
function isStalled(
  line: { readonly state: ClientSyncState },
  clock: { readonly isStalled: () => boolean },
): boolean {
  return line.state !== ClientSyncState.UNREADABLE && clock.isStalled();
}

/** The app's one full node. */
export const fullNodeProgress = createFullNodeProgress(Date.now);
