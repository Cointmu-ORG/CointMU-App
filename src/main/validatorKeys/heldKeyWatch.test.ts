import { rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HoldReason,
  KeyOrigin,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";
import { checkHeldKey, type HeldKeyWatchDeps } from "./heldKeyWatch";
import {
  readClearEpochs,
  readHoldReason,
  readKeyState,
  setHoldReason,
  setKeyStates,
  writeClearEpochs,
  writeKeyRecord,
} from "./keyRecord";
import type { KeyVault } from "./keyVault";
import { TEST_NOW_MS, temporaryVault } from "./keyVault.fixtures";
import type { LivenessResult } from "./livenessCheck";

const MINE = `0x${"ab".repeat(48)}`;
const EPOCH = 100;
const CLEAR: LivenessResult = {
  kind: "clear",
  rewardsEpoch: EPOCH - 2,
  finalizedEpoch: EPOCH - 1,
};

let vault: KeyVault;
let liveness: LivenessResult;
let isFullRunning: boolean;

beforeEach(async () => {
  vault = await temporaryVault();
  liveness = CLEAR;
  isFullRunning = true;
});

afterEach(() => rm(vault.nodeRoot, { recursive: true, force: true }));

function heldKey(state: ValidatorKeyState = ValidatorKeyState.HELD): void {
  writeKeyRecord(vault.store, {
    pubkey: MINE,
    origin: KeyOrigin.IMPORTED,
    createdAtMs: TEST_NOW_MS,
    slashingProtection: SlashingProtection.CONFIRMED_NONE,
    signingNotBeforeEpoch: null,
    passwordStorage: "file",
    encryptedPassword: null,
  });
  setKeyStates(vault.store, [MINE], state);
  setHoldReason(vault.store, MINE, HoldReason.UNCHECKED);
}

function deps() {
  return {
    vault,
    epoch: EPOCH,
    checkLiveness: vi.fn(async () => liveness),
    importSlashing: async () => undefined,
    isFullRunning: () => isFullRunning,
    restart: vi.fn<() => void>(),
  } satisfies HeldKeyWatchDeps;
}

describe("checkHeldKey", () => {
  it("restarts full mode once the release is due, so the guard loads the key", async () => {
    heldKey();
    writeClearEpochs(vault.store, MINE, [EPOCH - 4, EPOCH - 3]);
    const d = deps();

    await checkHeldKey(d);

    expect(d.restart).toHaveBeenCalledOnce();
    expect(readClearEpochs(vault.store, MINE)).toEqual([
      EPOCH - 4,
      EPOCH - 3,
      EPOCH - 2,
    ]);
    // The restart's own guard moves the key back.
    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.HELD);
  });

  it("only gathers clear epochs while full mode does not run", async () => {
    heldKey();
    writeClearEpochs(vault.store, MINE, [EPOCH - 4, EPOCH - 3]);
    isFullRunning = false;
    const d = deps();

    await checkHeldKey(d);

    expect(d.restart).not.toHaveBeenCalled();
    expect(readClearEpochs(vault.store, MINE)).toHaveLength(3);
  });

  it("waits while fewer than 3 epochs in a row are clear", async () => {
    heldKey();
    const d = deps();

    await checkHeldKey(d);

    expect(d.restart).not.toHaveBeenCalled();
    expect(readClearEpochs(vault.store, MINE)).toEqual([EPOCH - 2]);
  });

  it("marks a held key blocked when it is live elsewhere", async () => {
    heldKey();
    writeClearEpochs(vault.store, MINE, [EPOCH - 4, EPOCH - 3]);
    liveness = { kind: "live", by: "attestation" };
    const d = deps();

    await checkHeldKey(d);

    expect(d.restart).not.toHaveBeenCalled();
    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.BLOCKED);
    expect(readHoldReason(vault.store, MINE)).toBeNull();
    expect(readClearEpochs(vault.store, MINE)).toEqual([]);
  });

  it("checks nothing for a key that is not held", async () => {
    heldKey(ValidatorKeyState.ACTIVE_HERE);
    const d = deps();

    await checkHeldKey(d);

    expect(d.checkLiveness).not.toHaveBeenCalled();
    expect(d.restart).not.toHaveBeenCalled();
  });

  it("checks nothing without a key", async () => {
    const d = deps();

    await checkHeldKey(d);

    expect(d.checkLiveness).not.toHaveBeenCalled();
  });
});
