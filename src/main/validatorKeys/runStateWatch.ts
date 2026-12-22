/**
 * Follows the validator's run state (phase 14 L10): one poll reads the key
 * state and, while full mode runs, the keymanager list and Nimbus's sync.
 */
import type {
  ValidatorKeyState,
  ValidatorRunState,
} from "../../bridge/validator-keys";
import { deriveRunState, nextSyncedAtMs } from "./runState";

export interface RunStateReads {
  /** The install's key and its state; null without a key. */
  readonly key: () => {
    readonly pubkey: string;
    readonly state: ValidatorKeyState;
  } | null;
  readonly isFullRunning: () => boolean;
  /** The local keymanager lists the key. */
  readonly isListed: (pubkey: string) => Promise<boolean>;
  /** The local Nimbus is not syncing. */
  readonly isSynced: () => Promise<boolean>;
  readonly now: () => number;
  readonly epochOf: (ms: number) => number;
  readonly epochStartMs: (epoch: number) => number;
}

export interface RunStateWatch {
  /** Reads once and tells a change. */
  readonly poll: () => Promise<void>;
  /** The last state; null without a key. */
  readonly current: () => ValidatorRunState | null;
}

async function readNimbus(
  reads: RunStateReads,
  pubkey: string,
): Promise<{ isListed: boolean; isSynced: boolean }> {
  try {
    const [isListed, isSynced] = await Promise.all([
      reads.isListed(pubkey),
      reads.isSynced(),
    ]);
    return { isListed, isSynced };
  } catch (err) {
    // Starting, restarting or stopping: the next poll reads it again.
    console.debug("[validator:run-state] Nimbus unread:", err);
    return { isListed: false, isSynced: false };
  }
}

/**
 * @param reads - See RunStateReads.
 * @param onChange - Hears each new state.
 * @returns The watch; the caller polls it.
 */
export function createRunStateWatch(
  reads: RunStateReads,
  onChange: (state: ValidatorRunState | null) => void,
): RunStateWatch {
  let state: ValidatorRunState | null = null;
  let syncedAtMs: number | null = null;
  const poll = async (): Promise<void> => {
    const key = reads.key();
    const isFullRunning = reads.isFullRunning();
    const seen =
      key === null || !isFullRunning
        ? { isListed: false, isSynced: false }
        : await readNimbus(reads, key.pubkey);
    const nowMs = reads.now();
    syncedAtMs = nextSyncedAtMs(syncedAtMs, seen, nowMs);
    const next =
      key === null
        ? null
        : deriveRunState({
            keyState: key.state,
            isFullRunning,
            ...seen,
            syncedAtMs,
            nowMs,
            epochOf: reads.epochOf,
            epochStartMs: reads.epochStartMs,
          });
    if (next === state) return;
    state = next;
    onChange(next);
  };
  return { poll, current: () => state };
}
