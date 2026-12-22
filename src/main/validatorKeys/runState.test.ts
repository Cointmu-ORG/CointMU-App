import { describe, expect, it } from "vitest";
import {
  ValidatorKeyState,
  ValidatorRunState,
} from "../../bridge/validator-keys";
import { deriveRunState, nextSyncedAtMs, type RunStateInput } from "./runState";

const EPOCH_MS = 1000;
/** Synced in the middle of epoch 10: doppelganger ends at epoch 13's start. */
const SYNCED_AT_MS = 10_500;

function input(over: Partial<RunStateInput> = {}): RunStateInput {
  return {
    keyState: ValidatorKeyState.ACTIVE_HERE,
    isFullRunning: true,
    isListed: true,
    isSynced: true,
    syncedAtMs: SYNCED_AT_MS,
    nowMs: 20_000,
    epochOf: (ms) => Math.floor(ms / EPOCH_MS),
    epochStartMs: (epoch) => epoch * EPOCH_MS,
    ...over,
  };
}

describe("deriveRunState", () => {
  it("is none without a key", () => {
    expect(deriveRunState(input({ keyState: null }))).toBe(
      ValidatorRunState.NONE,
    );
  });

  it("is none for an active key while full mode does not run", () => {
    expect(deriveRunState(input({ isFullRunning: false }))).toBe(
      ValidatorRunState.NONE,
    );
  });

  it.each([
    ["not yet loaded", { isListed: false }],
    ["loaded on a syncing Nimbus", { isSynced: false, syncedAtMs: null }],
  ])("waits for sync when %s", (_, over) => {
    expect(deriveRunState(input(over))).toBe(
      ValidatorRunState.WAITING_FOR_SYNC,
    );
  });

  it("listens until the start of epochOf(syncedAt) + 3, then is active", () => {
    expect(deriveRunState(input({ nowMs: 12_999 }))).toBe(
      ValidatorRunState.DOPPELGANGER,
    );
    expect(deriveRunState(input({ nowMs: 13_000 }))).toBe(
      ValidatorRunState.ACTIVE,
    );
  });

  it.each([
    [ValidatorKeyState.HELD, ValidatorRunState.HELD],
    [ValidatorKeyState.BLOCKED, ValidatorRunState.BLOCKED],
    [ValidatorKeyState.MOVED_OUT, ValidatorRunState.MOVED_OUT],
    [ValidatorKeyState.EXITED, ValidatorRunState.EXITED],
  ])("shows %s whether or not full mode runs", (keyState, expected) => {
    expect(deriveRunState(input({ keyState }))).toBe(expected);
    expect(deriveRunState(input({ keyState, isFullRunning: false }))).toBe(
      expected,
    );
  });
});

describe("nextSyncedAtMs", () => {
  it("keeps the first time the key was seen loaded on a synced Nimbus", () => {
    expect(nextSyncedAtMs(null, { isListed: true, isSynced: true }, 5)).toBe(5);
    expect(nextSyncedAtMs(5, { isListed: true, isSynced: true }, 9)).toBe(5);
  });

  it.each([
    ["unloaded", { isListed: false, isSynced: true }],
    ["syncing again", { isListed: true, isSynced: false }],
  ])("starts over once the key is %s", (_, seen) => {
    expect(nextSyncedAtMs(5, seen, 9)).toBeNull();
  });
});
