/**
 * Importing an existing validator key (docs/node-architecture-2.0.md 3.1,
 * 3.3). The key goes to hold/ and does not run until phase 14's checks have
 * seen that it runs nowhere else.
 */
import {
  HoldReason,
  KeyOrigin,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";
import type { ChainParams } from "../network/networkProfiles";
import {
  findHeldFolder,
  readFolderSlashingFile,
  writeHeldKeystore,
} from "./keyFiles";
import {
  readKeyState,
  setHoldReason,
  setKeyStates,
  type ValidatorKeyRecord,
  writeKeyRecord,
} from "./keyRecord";
import { decryptKeystore } from "./keystore";
import { assertNoKey, type KeyVault, sealKey } from "./keyVault";
import { savePassword } from "./passwordStore";
import { checkInterchange, highestSigned } from "./slashingInterchange";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

/** How long a key without a slashing file stays silent, in whole epochs. */
export const NO_SIGNING_EPOCHS = 2;
/** Both profiles use the mainnet preset. */
const SLOTS_PER_EPOCH = 32;
const MS_PER_SECOND = 1000;

export interface ImportInput {
  readonly keystoreJson: string;
  readonly password: string;
  /** The EIP-3076 file; null when the user confirmed there is none. */
  readonly slashingJson: string | null;
}

/** @returns How long one epoch of the network lasts. */
export function epochLengthMs(params: ChainParams): number {
  return SLOTS_PER_EPOCH * params.slotDurationMs;
}

/** @returns The network's epoch at `nowMs`; 0 before its genesis. */
export function currentEpoch(params: ChainParams, nowMs: number): number {
  const sinceGenesisMs = nowMs - params.beaconGenesisTime * MS_PER_SECOND;
  return Math.max(0, Math.floor(sinceGenesisMs / epochLengthMs(params)));
}

/** @returns Whether the key's no-signing time (V11) is over at `epoch`. */
export function mayLoadKey(
  record: Pick<ValidatorKeyRecord, "signingNotBeforeEpoch">,
  epoch: number,
): boolean {
  return (
    record.signingNotBeforeEpoch === null ||
    epoch >= record.signingNotBeforeEpoch
  );
}

function parseKeystore(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    // The parser's message quotes the file, so it is dropped on purpose.
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.INVALID_INPUT,
      "Not an EIP-2335 keystore",
    );
  }
}

/** A keystore's own path is kept; one without a path gives an empty string. */
function pathOf(keystore: unknown): string {
  const { path } = keystore as { path?: unknown };
  return typeof path === "string" ? path : "";
}

/** The first epoch after NO_SIGNING_EPOCHS whole ones; the current one counts as begun. */
function firstSigningEpoch(params: ChainParams, nowMs: number): number {
  return currentEpoch(params, nowMs) + NO_SIGNING_EPOCHS + 1;
}

/**
 * A key that moved out may have signed elsewhere since: it comes back only
 * with a file that knows at least what it signed here (L13).
 * @throws ValidatorKeyError NEEDS_NEWER_SLASHING otherwise.
 */
async function assertNewerThanMoveOut(
  vault: KeyVault,
  params: ChainParams,
  pubkey: string,
  slashingJson: string | null,
): Promise<void> {
  if (readKeyState(vault.store, pubkey) !== ValidatorKeyState.MOVED_OUT) {
    return;
  }
  const folder = await findHeldFolder(vault.nodeRoot, pubkey);
  const exported =
    folder === null ? null : await readFolderSlashingFile(folder);
  if (exported === null) return;
  const subject = {
    pubkey,
    genesisValidatorsRoot: params.genesisValidatorsRoot,
  };
  const before = highestSigned(exported, subject);
  const brought =
    slashingJson === null ? null : highestSigned(slashingJson, subject);
  if (
    brought === null ||
    brought.slot < before.slot ||
    brought.targetEpoch < before.targetEpoch
  ) {
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.NEEDS_NEWER_SLASHING,
      "The slashing file is older than the move-out export",
    );
  }
}

/**
 * Checks the key and its slashing file, encrypts the key with a new random
 * password (V4) and writes it to hold/.
 * @returns The public key.
 * @throws ValidatorKeyError KEY_EXISTS, INVALID_INPUT, WRONG_PASSWORD,
 *   KEYSTORE_MISMATCH or INVALID_SLASHING_FILE; nothing is written then.
 */
export async function importValidatorKey(
  vault: KeyVault,
  params: ChainParams,
  input: ImportInput,
): Promise<string> {
  assertNoKey(vault);
  const original = parseKeystore(input.keystoreJson);
  const secret = await decryptKeystore(original, input.password);
  // First, because it also zeroes the secret whatever comes next.
  const sealed = await sealKey(secret, pathOf(original));
  const { slashingJson } = input;
  if (slashingJson !== null) {
    const { genesisValidatorsRoot } = params;
    const { pubkey } = sealed;
    checkInterchange(slashingJson, { pubkey, genesisValidatorsRoot });
  }
  await assertNewerThanMoveOut(vault, params, sealed.pubkey, slashingJson);
  assertNoKey(vault);
  const nowMs = vault.now();
  const stored = await savePassword(vault.passwords, sealed.password);
  await writeHeldKeystore(vault.nodeRoot, sealed.keystore, {
    nowMs,
    slashingJson,
  });
  setKeyStates(vault.store, [sealed.pubkey], ValidatorKeyState.HELD);
  setHoldReason(vault.store, sealed.pubkey, HoldReason.IMPORTED);
  writeKeyRecord(vault.store, {
    pubkey: sealed.pubkey,
    origin: KeyOrigin.IMPORTED,
    createdAtMs: nowMs,
    slashingProtection:
      slashingJson === null
        ? SlashingProtection.CONFIRMED_NONE
        : SlashingProtection.FILE,
    signingNotBeforeEpoch:
      slashingJson === null ? firstSigningEpoch(params, nowMs) : null,
    ...stored,
  });
  return sealed.pubkey;
}
