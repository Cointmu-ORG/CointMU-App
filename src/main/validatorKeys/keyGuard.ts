/**
 * The key guard before every Nimbus spawn (design 2.3 step 4, 3.3 guards 3
 * and 4; phase 14 L5, L6). It runs the liveness check for the install's key,
 * acts on keyDecision.ts, and moves every key that may not load to hold/.
 */
import { HoldReason, ValidatorKeyState } from "../../bridge/validator-keys";
import { moveValidatorKeysToHold } from "../nimbus/nimbusExit";
import { mayLoadKey } from "./importKey";
import { decideKey, type KeyDecision, nextClearEpochs } from "./keyDecision";
import {
  findHeldFolder,
  hasRemoteKeystore,
  inKeyFileOrder,
  readFolderSlashingFile,
  returnHeldKeystore,
} from "./keyFiles";
import {
  KeyRecordError,
  type KeyStore,
  readClearEpochs,
  readKeyRecord,
  readKeyState,
  readLastRunEndMs,
  setHoldReason,
  setKeyStates,
  setLastRunEndMs,
  type ValidatorKeyRecord,
  writeClearEpochs,
} from "./keyRecord";
import type { KeyVault } from "./keyVault";
import type { LivenessResult } from "./livenessCheck";

export interface KeyGuardDeps {
  readonly vault: KeyVault;
  /** The network's current epoch. */
  readonly epoch: number;
  /**
   * The liveness check through the gateway pair; null on a network without
   * chain parameters, where no key may load.
   */
  readonly checkLiveness:
    ((pubkey: string, notBeforeMs: number) => Promise<LivenessResult>) | null;
  /** slashingdb import, checked (slashingImport.ts). Nimbus is not running. */
  readonly importSlashing: (pubkey: string, json: string) => Promise<void>;
}

export interface KeyGuardOutcome {
  /** The key Nimbus may load now, or null. */
  readonly loadable: string | null;
  /** The key came back from hold/ in this run. */
  readonly released: boolean;
}

const NOTHING: KeyGuardOutcome = { loadable: null, released: false };

export function readRecordOrNone(store: KeyStore): ValidatorKeyRecord | null {
  try {
    return readKeyRecord(store);
  } catch (error) {
    if (!(error instanceof KeyRecordError)) throw error;
    console.error("[validator:guard] No key may load:", error.message);
    return null;
  }
}

/** Results that keep the key out; the others are the normal case. */
const WARN_KINDS: ReadonlySet<LivenessResult["kind"]> = new Set([
  "live",
  "unchecked",
  "exited",
]);

const CHECKED_STATES: ReadonlySet<ValidatorKeyState> = new Set([
  ValidatorKeyState.ACTIVE_HERE,
  ValidatorKeyState.HELD,
]);

/**
 * Runs the check when the key could load, stores its clear epochs and decides.
 * @returns The decision for the key.
 */
export async function assessKey(
  deps: KeyGuardDeps,
  record: ValidatorKeyRecord,
): Promise<KeyDecision> {
  const { store } = deps.vault;
  const { pubkey } = record;
  const state = readKeyState(store, pubkey);
  const mayLoad = mayLoadKey(record, deps.epoch);
  let liveness: LivenessResult | null = null;
  if (CHECKED_STATES.has(state) && mayLoad && deps.checkLiveness !== null) {
    liveness = await deps.checkLiveness(
      pubkey,
      readLastRunEndMs(store, pubkey),
    );
    const epochs = nextClearEpochs(readClearEpochs(store, pubkey), liveness);
    writeClearEpochs(store, pubkey, epochs);
  }
  if (liveness !== null && WARN_KINDS.has(liveness.kind)) {
    console.warn(`[validator:guard] Liveness check: ${liveness.kind}`);
  }
  return decideKey({
    state,
    mayLoad,
    liveness,
    clearEpochs: readClearEpochs(store, pubkey),
  });
}

/** Imports the key's slashing file, then moves it back; false keeps it held. */
async function release(deps: KeyGuardDeps, pubkey: string): Promise<boolean> {
  const root = deps.vault.nodeRoot;
  const folder = await findHeldFolder(root, pubkey);
  if (folder === null) {
    console.error("[validator:guard] The held keystore is missing");
    return false;
  }
  try {
    const slashingJson = await readFolderSlashingFile(folder);
    if (slashingJson !== null) await deps.importSlashing(pubkey, slashingJson);
    await returnHeldKeystore(root, folder, pubkey);
  } catch (err) {
    console.error("[validator:guard] The key stays held:", err);
    return false;
  }
  setKeyStates(deps.vault.store, [pubkey], ValidatorKeyState.ACTIVE_HERE);
  setHoldReason(deps.vault.store, pubkey, null);
  // From now on Nimbus's database holds the key's history (L14), and what it
  // signs is ours, not another machine's (L4).
  setLastRunEndMs(deps.vault.store, [pubkey], deps.vault.now());
  return true;
}

async function apply(
  deps: KeyGuardDeps,
  pubkey: string,
  decision: KeyDecision,
): Promise<KeyGuardOutcome> {
  const { store, nodeRoot } = deps.vault;
  if (decision.kind === "keep") {
    // Nimbus loads such a file with no password, whatever key it names.
    const isClean = !(await hasRemoteKeystore(nodeRoot, pubkey));
    return { loadable: isClean ? pubkey : null, released: false };
  }
  if (decision.kind === "release") {
    return (await release(deps, pubkey))
      ? { loadable: pubkey, released: true }
      : NOTHING;
  }
  if (decision.kind === "hold") {
    // First the state: if the move fails, no later start loads the key.
    setKeyStates(store, [pubkey], decision.state);
    setHoldReason(store, pubkey, decision.reason);
  }
  return NOTHING;
}

/**
 * The orphan stop could not confirm that an older Nimbus is gone (doc 3.3
 * guard 2, L9): an active key is held until the liveness check releases it.
 * @param vault - The key record and the node root.
 * @throws When a key cannot be moved.
 */
export function holdKeysForOrphan(vault: KeyVault): Promise<void> {
  return inKeyFileOrder(async () => {
    const record = readRecordOrNone(vault.store);
    const nowMs = vault.now();
    if (record !== null) {
      const { pubkey } = record;
      setLastRunEndMs(vault.store, [pubkey], nowMs);
      if (readKeyState(vault.store, pubkey) === ValidatorKeyState.ACTIVE_HERE) {
        setKeyStates(vault.store, [pubkey], ValidatorKeyState.HELD);
        setHoldReason(vault.store, pubkey, HoldReason.ORPHAN);
      }
    }
    await moveValidatorKeysToHold(vault.nodeRoot, nowMs);
  });
}

/**
 * The user stopped the other machine (L8): a blocked key is held, and its
 * last run kept, so the guard waits for 3 clear epochs before it loads.
 * @returns Whether the key was blocked.
 */
export function markOtherStopped(store: KeyStore): boolean {
  const record = readRecordOrNone(store);
  if (record === null) return false;
  if (readKeyState(store, record.pubkey) !== ValidatorKeyState.BLOCKED) {
    return false;
  }
  setKeyStates(store, [record.pubkey], ValidatorKeyState.HELD);
  setHoldReason(store, record.pubkey, HoldReason.RECHECK);
  writeClearEpochs(store, record.pubkey, []);
  return true;
}

/**
 * An orphan Nimbus of this app was stopped: it may have run the key until
 * now, so the guard skips the epochs before (L4).
 */
export function recordOrphanRunEnd(store: KeyStore, nowMs: number): void {
  const record = readRecordOrNone(store);
  if (record !== null) setLastRunEndMs(store, [record.pubkey], nowMs);
}

/**
 * @param deps - See KeyGuardDeps.
 * @returns The key Nimbus may load, after every other key went to hold/.
 * @throws When a key cannot be moved; Nimbus must not start then.
 */
export function guardKeys(deps: KeyGuardDeps): Promise<KeyGuardOutcome> {
  return inKeyFileOrder(async () => {
    const record = readRecordOrNone(deps.vault.store);
    const outcome =
      record === null
        ? NOTHING
        : await apply(deps, record.pubkey, await assessKey(deps, record));
    const held = await moveValidatorKeysToHold(
      deps.vault.nodeRoot,
      deps.vault.now(),
      (pubkey) => pubkey !== outcome.loadable,
    );
    if (held.length > 0) {
      console.warn(`[validator:guard] Moved ${held.length} keys to hold`);
    }
    return outcome;
  });
}
