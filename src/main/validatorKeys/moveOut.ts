/**
 * Move out (phase 14 L12): the key leaves Nimbus with its signing history,
 * is marked moved-out so it never loads here again, waits in hold/, and is
 * written to a folder the user picks.
 */
import type { IKeystore } from "@chainsafe/bls-keystore";
import { ValidatorKeyState } from "../../bridge/validator-keys";
import type { KeymanagerClient } from "../nimbus/keymanagerClient";
import { moveValidatorKeysToHold } from "../nimbus/nimbusExit";
import {
  findHeldFolder,
  inKeyFileOrder,
  readActiveKeystore,
  writeFolderSlashingFile,
  writeHeldKeystore,
} from "./keyFiles";
import { readRecordOrNone } from "./keyGuard";
import {
  readKeyState,
  readLastRunEndMs,
  setHoldReason,
  setKeyStates,
  type ValidatorKeyRecord,
  writeClearEpochs,
} from "./keyRecord";
import type { KeyVault } from "./keyVault";
import { writeMoveOutFiles } from "./moveOutFiles";
import {
  readSlashingProtection,
  type SlashingExportDeps,
} from "./slashingExport";
import { exportableInterchange } from "./slashingInterchange";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

export const MIN_MOVE_OUT_PASSWORD_LENGTH = 8;
/** Keymanager DELETE statuses that leave Nimbus without the key. */
const GIVEN_UP = new Set(["deleted", "not_active"]);

export interface MoveOutDeps {
  readonly vault: KeyVault;
  readonly slashing: SlashingExportDeps;
  /** The local keymanager; null while full mode does not run. */
  readonly api: KeymanagerClient | null;
  readonly isStarting: () => boolean;
  /** Asks where to write; null when the user closed the dialog. */
  readonly pickFolder: () => Promise<string | null>;
}

const fail = (code: ValidatorKeyErrorCode, message: string): never => {
  throw new ValidatorKeyError(code, message);
};

/** @returns null for a held key: validators/ has no copy of it. */
async function readActiveKeystoreOrNone(
  root: string,
  pubkey: string,
): Promise<IKeystore | null> {
  try {
    return (await readActiveKeystore(root, pubkey)) as IKeystore;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/** @returns Whether Nimbus has the key; throws when it cannot say. */
async function isListed(deps: MoveOutDeps, pubkey: string): Promise<boolean> {
  if (deps.api === null) return false;
  try {
    return (await deps.api.listKeystores()).includes(pubkey);
  } catch (err) {
    console.error("[validator:move-out] Keymanager unread:", err);
    return fail(ValidatorKeyErrorCode.MOVE_OUT_FAILED, "Keymanager unread");
  }
}

/** keymanager DELETE: Nimbus stops the key and gives its history back. */
async function deleteFromNimbus(
  deps: MoveOutDeps,
  pubkey: string,
): Promise<string> {
  const answer = (await deps.api?.deleteKeystores([pubkey])) as {
    data?: { status?: unknown }[];
    slashing_protection?: unknown;
  };
  const status = answer.data?.[0]?.status;
  const json = answer.slashing_protection;
  if (typeof status !== "string" || !GIVEN_UP.has(status)) {
    return fail(ValidatorKeyErrorCode.MOVE_OUT_FAILED, `Delete: ${status}`);
  }
  if (typeof json !== "string") {
    return fail(ValidatorKeyErrorCode.MOVE_OUT_FAILED, "No slashing data");
  }
  const { genesisValidatorsRoot } = deps.slashing;
  return exportableInterchange(json, { pubkey, genesisValidatorsRoot });
}

async function historyOf(
  deps: MoveOutDeps,
  record: ValidatorKeyRecord,
): Promise<string> {
  if (await isListed(deps, record.pubkey)) {
    return deleteFromNimbus(deps, record.pubkey);
  }
  const lastRunEndMs = readLastRunEndMs(deps.vault.store, record.pubkey);
  return readSlashingProtection(deps.slashing, record, lastRunEndMs);
}

/** Takes the key out of Nimbus and into hold/, with its history next to it. */
async function takeOut(
  deps: MoveOutDeps,
  record: ValidatorKeyRecord,
): Promise<void> {
  const { store, nodeRoot } = deps.vault;
  const { pubkey } = record;
  // Before the delete: Nimbus removes its own copy.
  const keystore = await readActiveKeystoreOrNone(nodeRoot, pubkey);
  let history = await historyOf(deps, record);
  setKeyStates(store, [pubkey], ValidatorKeyState.MOVED_OUT);
  setHoldReason(store, pubkey, null);
  writeClearEpochs(store, pubkey, []);
  const nowMs = deps.vault.now();
  const moved = await moveValidatorKeysToHold(
    nodeRoot,
    nowMs,
    (key) => key === pubkey,
  );
  if (moved.length === 0 && keystore !== null) {
    await writeHeldKeystore(nodeRoot, keystore, { nowMs, slashingJson: null });
  }
  // A start may have loaded the key meanwhile: it gives it up again.
  if (await isListed(deps, pubkey)) {
    history = await deleteFromNimbus(deps, pubkey);
  }
  const folder = await findHeldFolder(nodeRoot, pubkey);
  if (folder === null) return fail(ValidatorKeyErrorCode.NO_KEY, "No keystore");
  await writeFolderSlashingFile(folder, history);
}

function requireMovable(
  deps: MoveOutDeps,
  password: string,
): ValidatorKeyRecord {
  if (password.length < MIN_MOVE_OUT_PASSWORD_LENGTH) {
    fail(ValidatorKeyErrorCode.PASSWORD_TOO_SHORT, "Password too short");
  }
  if (deps.isStarting()) {
    fail(ValidatorKeyErrorCode.NODE_STARTING, "A full start runs");
  }
  const record = readRecordOrNone(deps.vault.store);
  return record ?? fail(ValidatorKeyErrorCode.NO_KEY, "No validator key");
}

/**
 * @param deps - See MoveOutDeps.
 * @param password - Encrypts the written keystore; at least 8 characters.
 * @returns False when the user closed the folder dialog; the key stays
 *   moved-out in hold/, and Move out again writes its files.
 * @throws ValidatorKeyError PASSWORD_TOO_SHORT, NODE_STARTING, NO_KEY,
 *   MOVE_OUT_FAILED (nothing changed), NO_SLASHING_HISTORY, EXPORT_FAILED,
 *   FILE_EXISTS or PASSWORD_UNAVAILABLE.
 */
export async function moveOut(
  deps: MoveOutDeps,
  password: string,
): Promise<boolean> {
  const record = requireMovable(deps, password);
  const { store, nodeRoot } = deps.vault;
  if (readKeyState(store, record.pubkey) !== ValidatorKeyState.MOVED_OUT) {
    await inKeyFileOrder(() => takeOut(deps, record));
  }
  const held = await findHeldFolder(nodeRoot, record.pubkey);
  if (held === null) return fail(ValidatorKeyErrorCode.NO_KEY, "No keystore");
  const target = await deps.pickFolder();
  if (target === null) return false;
  await writeMoveOutFiles(deps.vault, record, { held, target }, password);
  return true;
}
