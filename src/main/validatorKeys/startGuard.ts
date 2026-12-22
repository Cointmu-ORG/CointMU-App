/**
 * Which key Nimbus may load, and the password file around that load
 * (docs/node-architecture-2.0.md 3.1, 3.3; phase 12 rulings V1, V7, V9).
 */
import { KeyOrigin, ValidatorKeyState } from "../../bridge/validator-keys";
import {
  type KeymanagerClient,
  KeymanagerError,
} from "../nimbus/keymanagerClient";
import { moveValidatorKeysToHold } from "../nimbus/nimbusExit";
import type { NimbusHandle } from "../nimbus/nimbusProcess";
import { mayLoadKey } from "./importKey";
import {
  hasRemoteKeystore,
  inKeyFileOrder,
  removePasswordFiles,
  writePasswordFile,
} from "./keyFiles";
import { guardKeys, type KeyGuardDeps, readRecordOrNone } from "./keyGuard";
import {
  type KeyStore,
  readKeyState,
  setLastRunEndMs,
  type ValidatorKeyRecord,
} from "./keyRecord";
import type { KeyVault } from "./keyVault";
import { loadPassword } from "./passwordStore";

export const KEY_LOAD_POLL_MS = 1000;
/** Nimbus decrypts the key before its keymanager answers; a slow disk adds to that. */
export const KEY_LOAD_TIMEOUT_MS = 180_000;

/**
 * The install's key while it is active here and past its silent time; an
 * imported key is active only after the guard released it (phase 14).
 */
function loadableRecord(
  vault: KeyVault,
  epoch: number,
): ValidatorKeyRecord | null {
  const record = readRecordOrNone(vault.store);
  if (record === null) return null;
  const state = readKeyState(vault.store, record.pubkey);
  if (state !== ValidatorKeyState.ACTIVE_HERE) return null;
  return mayLoadKey(record, epoch) ? record : null;
}

/**
 * Moves every key Nimbus may not load out of its reach, before it starts.
 * @param vault - The key record and the node root.
 * @param epoch - The network's current epoch.
 * @returns The pubkeys moved to hold/.
 * @throws When a key cannot be moved; Nimbus must not start then.
 */
export function holdForeignKeys(
  vault: KeyVault,
  epoch: number,
): Promise<readonly string[]> {
  return inKeyFileOrder(async () => {
    const mine = loadableRecord(vault, epoch)?.pubkey;
    const isMineClean =
      mine !== undefined && !(await hasRemoteKeystore(vault.nodeRoot, mine));
    const held = await moveValidatorKeysToHold(
      vault.nodeRoot,
      vault.now(),
      (pubkey) => !isMineClean || pubkey !== mine,
    );
    if (held.length > 0) {
      console.warn(`[validator:guard] Moved ${held.length} keys to hold`);
    }
    return held;
  });
}

/**
 * Removes the created key's password file, also one a crash left behind.
 * An imported key never gets one, so a file of that name is the user's own.
 * @param store - The settings store.
 * @param root - The node root, `<userData>/node`.
 */
export async function removeRecordedPassword(
  store: KeyStore,
  root: string,
): Promise<void> {
  const record = readRecordOrNone(store);
  if (record === null) return;
  // An imported key gets one from the app only once the guard released it.
  const isOurs =
    record.origin === KeyOrigin.CREATED ||
    readKeyState(store, record.pubkey) === ValidatorKeyState.ACTIVE_HERE;
  if (isOurs) await removePasswordFiles(root, record.pubkey);
}

export interface KeyLoadDeps extends KeyGuardDeps {
  readonly api: KeymanagerClient;
  /** The wallet address (N17); null leaves Nimbus's own setting. */
  readonly feeRecipient: string | null;
  readonly sleep: (ms: number) => Promise<void>;
}

async function isListed(
  api: KeymanagerClient,
  pubkey: string,
): Promise<boolean> {
  try {
    return (await api.listKeystores()).includes(pubkey);
  } catch (error) {
    // The keymanager is not up yet; the poll's time limit ends the wait.
    if (error instanceof KeymanagerError) return false;
    throw error;
  }
}

async function pollUntilListed(
  deps: KeyLoadDeps,
  pubkey: string,
  hasExited: () => boolean,
): Promise<boolean> {
  const { now } = deps.vault;
  const deadlineMs = now() + KEY_LOAD_TIMEOUT_MS;
  while (now() < deadlineMs) {
    if (hasExited()) return false;
    if (await isListed(deps.api, pubkey)) return true;
    await deps.sleep(KEY_LOAD_POLL_MS);
  }
  console.warn("[validator:load] Nimbus did not list the key in time");
  return false;
}

async function syncFeeRecipient(
  deps: KeyLoadDeps,
  pubkey: string,
): Promise<void> {
  const { api, feeRecipient } = deps;
  if (feeRecipient === null) return;
  try {
    const current = await api.getFeeRecipient(pubkey);
    if (current.toLowerCase() === feeRecipient.toLowerCase()) return;
    await api.setFeeRecipient(pubkey, feeRecipient);
  } catch (error) {
    // Nimbus still has the address from its start arguments.
    console.error("[validator:load] Fee recipient not checked:", error);
  }
}

/** Waits until Nimbus has the key or has exited, then removes the password. */
async function finishLoad(
  deps: KeyLoadDeps,
  pubkey: string,
  handle: NimbusHandle,
): Promise<boolean> {
  let hasExited = false;
  const exited = handle.exited.then(() => {
    hasExited = true;
    return false;
  });
  let isLoaded: boolean;
  try {
    isLoaded = await Promise.race([
      pollUntilListed(deps, pubkey, () => hasExited),
      exited,
    ]);
  } finally {
    await removePasswordFiles(deps.vault.nodeRoot, pubkey);
  }
  if (isLoaded) await syncFeeRecipient(deps, pubkey);
  return isLoaded;
}

/**
 * Starts Nimbus with the password file of the key it may load. Nimbus
 * v26.11.2 reads that file only at its start, and exits without it, so it is
 * written before every spawn and removed once the key is loaded (V7). Every
 * spawn, a restart included, first runs the key guard: the liveness check,
 * a release from hold/, and the hold of every key that may not run (L5, L6).
 * @param deps - See KeyLoadDeps.
 * @param spawnNimbus - Spawns Nimbus; null when its binary is not usable.
 * @returns The process, and whether it loaded the key (later).
 * @throws Before any spawn: ValidatorKeyError PASSWORD_UNAVAILABLE, or what
 *   guardKeys throws. Later: what `spawnNimbus` throws.
 */
export async function spawnWithKey(
  deps: KeyLoadDeps,
  spawnNimbus: () => Promise<NimbusHandle | null>,
): Promise<{ handle: NimbusHandle | null; loaded: Promise<boolean> }> {
  const { vault } = deps;
  await removeRecordedPassword(vault.store, vault.nodeRoot);
  const { loadable } = await guardKeys(deps);
  const record = loadable === null ? null : loadableRecord(vault, deps.epoch);
  if (record === null) {
    return { handle: await spawnNimbus(), loaded: Promise.resolve(false) };
  }
  const password = await loadPassword(vault.passwords, record);
  await writePasswordFile(vault.nodeRoot, record.pubkey, password);
  let handle: NimbusHandle | null = null;
  try {
    handle = await spawnNimbus();
  } finally {
    if (handle === null) {
      await removePasswordFiles(vault.nodeRoot, record.pubkey);
    }
  }
  if (handle === null) return { handle, loaded: Promise.resolve(false) };
  // Until it exits, the key may sign here: the guard skips those epochs (L4).
  const { pubkey } = record;
  void handle.exited.then(() =>
    setLastRunEndMs(vault.store, [pubkey], vault.now()),
  );
  return { handle, loaded: finishLoad(deps, pubkey, handle) };
}
