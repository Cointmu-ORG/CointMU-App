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
import { removePasswordFiles, writePasswordFile } from "./keyFiles";
import {
  KeyRecordError,
  readKeyRecord,
  readKeyState,
  type ValidatorKeyRecord,
} from "./keyRecord";
import type { KeyVault } from "./keyVault";
import { loadPassword } from "./passwordStore";

export const KEY_LOAD_POLL_MS = 1000;
/** Nimbus decrypts the key before its keymanager answers; a slow disk adds to that. */
export const KEY_LOAD_TIMEOUT_MS = 180_000;

function readRecordOrNone(vault: KeyVault): ValidatorKeyRecord | null {
  try {
    return readKeyRecord(vault.store);
  } catch (error) {
    if (!(error instanceof KeyRecordError)) throw error;
    console.error("[validator:guard] No key may load:", error.message);
    return null;
  }
}

/** Only a key created on this install, not blocked, past its silent time. */
function loadableRecord(
  vault: KeyVault,
  epoch: number,
): ValidatorKeyRecord | null {
  const record = readRecordOrNone(vault);
  if (record === null || record.origin !== KeyOrigin.CREATED) return null;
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
export async function holdForeignKeys(
  vault: KeyVault,
  epoch: number,
): Promise<readonly string[]> {
  const mine = loadableRecord(vault, epoch)?.pubkey;
  return moveValidatorKeysToHold(
    vault.nodeRoot,
    vault.now(),
    (pubkey) => pubkey.toLowerCase() !== mine,
  );
}

export interface KeyLoadDeps {
  readonly vault: KeyVault;
  readonly epoch: number;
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
  for (let ms = 0; ms < KEY_LOAD_TIMEOUT_MS; ms += KEY_LOAD_POLL_MS) {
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
    await removePasswordFiles(deps.vault.nodeRoot);
  }
  if (isLoaded) await syncFeeRecipient(deps, pubkey);
  return isLoaded;
}

/**
 * Starts Nimbus with the password file of the key it may load. Nimbus
 * v26.11.2 reads that file only at its start, and exits without it, so it is
 * written before every spawn and removed once the key is loaded (V7).
 * @param deps - See KeyLoadDeps.
 * @param spawnNimbus - Spawns Nimbus; null when its binary is not usable.
 * @returns The process, and whether it loaded the key (later).
 * @throws ValidatorKeyError PASSWORD_UNAVAILABLE before any spawn, or what
 *   `spawnNimbus` throws.
 */
export async function spawnWithKey(
  deps: KeyLoadDeps,
  spawnNimbus: () => Promise<NimbusHandle | null>,
): Promise<{ handle: NimbusHandle | null; loaded: Promise<boolean> }> {
  const { vault } = deps;
  const record = loadableRecord(vault, deps.epoch);
  await removePasswordFiles(vault.nodeRoot);
  if (record === null) {
    return { handle: await spawnNimbus(), loaded: Promise.resolve(false) };
  }
  const password = await loadPassword(vault.passwords, record);
  await writePasswordFile(vault.nodeRoot, record.pubkey, password);
  let handle: NimbusHandle | null = null;
  try {
    handle = await spawnNimbus();
  } finally {
    if (handle === null) await removePasswordFiles(vault.nodeRoot);
  }
  return {
    handle,
    loaded:
      handle === null
        ? Promise.resolve(false)
        : finishLoad(deps, record.pubkey, handle),
  };
}
