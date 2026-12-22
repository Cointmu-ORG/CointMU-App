/**
 * The validator's run state for the node card and the tray (phase 14 L10).
 * Display only: no guard reads it.
 */
import {
  ValidatorKeyState,
  ValidatorRunState,
} from "../../bridge/validator-keys";

/**
 * Nimbus listens for 2 whole epochs after it synced (doc 3.3, N10): the one
 * it synced in is partial, so it attests from the start of the 3rd after it.
 */
export const DOPPELGANGER_EPOCHS = 3;

export interface RunStateInput {
  /** null: no key on this install. */
  readonly keyState: ValidatorKeyState | null;
  readonly isFullRunning: boolean;
  /** The keymanager lists the key. */
  readonly isListed: boolean;
  /** Nimbus's /eth/v1/node/syncing says it is not syncing. */
  readonly isSynced: boolean;
  /** When the key was first seen listed on a synced Nimbus (nextSyncedAtMs). */
  readonly syncedAtMs: number | null;
  readonly nowMs: number;
  readonly epochOf: (ms: number) => number;
  readonly epochStartMs: (epoch: number) => number;
}

const STATE_SHOWN: Readonly<Record<ValidatorKeyState, ValidatorRunState>> = {
  [ValidatorKeyState.ACTIVE_HERE]: ValidatorRunState.ACTIVE,
  [ValidatorKeyState.HELD]: ValidatorRunState.HELD,
  [ValidatorKeyState.BLOCKED]: ValidatorRunState.BLOCKED,
  [ValidatorKeyState.MOVED_OUT]: ValidatorRunState.MOVED_OUT,
  [ValidatorKeyState.EXITED]: ValidatorRunState.EXITED,
};

/** @returns What the validator does now; see RunStateInput. */
export function deriveRunState(input: RunStateInput): ValidatorRunState {
  if (input.keyState === null) return ValidatorRunState.NONE;
  if (input.keyState !== ValidatorKeyState.ACTIVE_HERE) {
    return STATE_SHOWN[input.keyState];
  }
  if (!input.isFullRunning) return ValidatorRunState.NONE;
  if (!input.isListed || input.syncedAtMs === null) {
    return ValidatorRunState.WAITING_FOR_SYNC;
  }
  const listensUntilMs = input.epochStartMs(
    input.epochOf(input.syncedAtMs) + DOPPELGANGER_EPOCHS,
  );
  return input.nowMs < listensUntilMs
    ? ValidatorRunState.DOPPELGANGER
    : ValidatorRunState.ACTIVE;
}

/**
 * @param previous - The last value; null before the key ran synced.
 * @param seen - What the poll saw.
 * @param nowMs - The poll's time.
 * @returns The first time of the current run of synced, listed polls.
 */
export function nextSyncedAtMs(
  previous: number | null,
  seen: { readonly isListed: boolean; readonly isSynced: boolean },
  nowMs: number,
): number | null {
  if (!seen.isListed || !seen.isSynced) return null;
  return previous ?? nowMs;
}
