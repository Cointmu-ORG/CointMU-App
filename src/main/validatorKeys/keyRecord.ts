/**
 * What the settings store knows about this install's one validator key (N14).
 * The generic settings IPC refuses every `validator` key, so only main reads
 * and writes these.
 */
import {
  HoldReason,
  KeyOrigin,
  PasswordStorage,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";

/** Store section of the key record and the key states. */
export const VALIDATOR_SECTION = "validator";
export const KEY_RECORD_KEY = `${VALIDATOR_SECTION}.key`;
/** Store map pubkey → key state (R9). */
export const KEY_STATES_KEY = `${VALIDATOR_SECTION}.keyStates`;
/** Store maps pubkey → hold reason, last run end (ms), clear epochs (L1, L4, L5). */
export const HOLD_REASONS_KEY = `${VALIDATOR_SECTION}.holdReasons`;
export const LAST_RUN_END_KEY = `${VALIDATOR_SECTION}.lastRunEndMs`;
export const CLEAR_EPOCHS_KEY = `${VALIDATOR_SECTION}.clearEpochs`;
/** Store map pubkey → when its exit was last sent, ms (phase 16 E4). */
export const EXIT_SENT_KEY = `${VALIDATOR_SECTION}.exitSentMs`;

/** @returns Whether a dotted store key is in the section only this module writes. */
export function isValidatorSettingKey(key: string): boolean {
  return /^validator(?:$|[.[])/.test(key);
}

/** A compressed BLS public key, as Nimbus names its folders. */
export const PUBKEY_PATTERN = /^0x[0-9a-f]{96}$/;

export interface ValidatorKeyRecord {
  readonly pubkey: string;
  readonly origin: KeyOrigin;
  readonly createdAtMs: number;
  readonly slashingProtection: SlashingProtection;
  /** No signature before this epoch (import without an EIP-3076 file). */
  readonly signingNotBeforeEpoch: number | null;
  readonly passwordStorage: PasswordStorage;
  /** base64 of safeStorage's output; null with the file storage. */
  readonly encryptedPassword: string | null;
}

export interface KeyStore {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
}

const isOneOf = (values: object, value: unknown): boolean =>
  Object.values(values).includes(value);

const isCount = (value: unknown): boolean =>
  Number.isSafeInteger(value) && (value as number) >= 0;

function isKeyRecord(value: unknown): value is ValidatorKeyRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.pubkey === "string" &&
    PUBKEY_PATTERN.test(record.pubkey) &&
    isOneOf(KeyOrigin, record.origin) &&
    isCount(record.createdAtMs) &&
    isOneOf(SlashingProtection, record.slashingProtection) &&
    (record.signingNotBeforeEpoch === null ||
      isCount(record.signingNotBeforeEpoch)) &&
    isOneOf(PasswordStorage, record.passwordStorage) &&
    (record.encryptedPassword === null ||
      typeof record.encryptedPassword === "string")
  );
}

/** A stored record that main cannot read; its key must not run or be replaced. */
export class KeyRecordError extends Error {
  override name = "KeyRecordError";
}

/**
 * @returns The key record, or null when this install has no key.
 * @throws {KeyRecordError} When the stored record is malformed.
 */
export function readKeyRecord(store: KeyStore): ValidatorKeyRecord | null {
  const value = store.get(KEY_RECORD_KEY) ?? null;
  if (value === null) return null;
  if (!isKeyRecord(value)) {
    throw new KeyRecordError("The stored validator key record is malformed");
  }
  return value;
}

export function writeKeyRecord(
  store: KeyStore,
  record: ValidatorKeyRecord,
): void {
  store.set(KEY_RECORD_KEY, record);
}

/** Reads one pubkey-keyed map of the section; anything else reads as empty. */
function readMap(store: KeyStore, key: string): Record<string, unknown> {
  const stored = store.get(key);
  return typeof stored === "object" && stored !== null && !Array.isArray(stored)
    ? { ...(stored as Record<string, unknown>) }
    : {};
}

function setInMap(
  store: KeyStore,
  key: string,
  entries: Readonly<Record<string, unknown>>,
): void {
  const map = readMap(store, key);
  for (const [pubkey, value] of Object.entries(entries)) {
    if (value === null) delete map[pubkey];
    else map[pubkey] = value;
  }
  store.set(key, map);
}

/** Sets one state for every given key and keeps the others. */
export function setKeyStates(
  store: KeyStore,
  pubkeys: readonly string[],
  state: ValidatorKeyState,
): void {
  setInMap(
    store,
    KEY_STATES_KEY,
    Object.fromEntries(pubkeys.map((pubkey) => [pubkey, state])),
  );
}

/** Phase 12 stored a held import as this (L1). */
const LEGACY_IMPORTED_HELD = "imported-held";

/** @returns The key's state; a missing or unknown one counts as blocked. */
export function readKeyState(
  store: KeyStore,
  pubkey: string,
): ValidatorKeyState {
  const state = readMap(store, KEY_STATES_KEY)[pubkey];
  if (state === LEGACY_IMPORTED_HELD) return ValidatorKeyState.HELD;
  return isOneOf(ValidatorKeyState, state)
    ? (state as ValidatorKeyState)
    : ValidatorKeyState.BLOCKED;
}

/** @returns Why the key is held, or null. */
export function readHoldReason(
  store: KeyStore,
  pubkey: string,
): HoldReason | null {
  const reason = readMap(store, HOLD_REASONS_KEY)[pubkey];
  return isOneOf(HoldReason, reason) ? (reason as HoldReason) : null;
}

/** Sets or, with null, removes the key's hold reason. */
export function setHoldReason(
  store: KeyStore,
  pubkey: string,
  reason: HoldReason | null,
): void {
  setInMap(store, HOLD_REASONS_KEY, { [pubkey]: reason });
}

/** @returns When a Nimbus of this app last stopped with the key; 0 = never (L4). */
export function readLastRunEndMs(store: KeyStore, pubkey: string): number {
  const value = readMap(store, LAST_RUN_END_KEY)[pubkey];
  return isCount(value) ? (value as number) : 0;
}

/** Records a run's end for every given key; an older time never wins. */
export function setLastRunEndMs(
  store: KeyStore,
  pubkeys: readonly string[],
  atMs: number,
): void {
  setInMap(
    store,
    LAST_RUN_END_KEY,
    Object.fromEntries(
      pubkeys.map((pubkey) => [
        pubkey,
        Math.max(atMs, readLastRunEndMs(store, pubkey)),
      ]),
    ),
  );
}

/** @returns When this install last sent the key's exit, or null. */
export function readExitSentMs(store: KeyStore, pubkey: string): number | null {
  const value = readMap(store, EXIT_SENT_KEY)[pubkey];
  return isCount(value) ? (value as number) : null;
}

export function setExitSentMs(
  store: KeyStore,
  pubkey: string,
  atMs: number,
): void {
  setInMap(store, EXIT_SENT_KEY, { [pubkey]: atMs });
}

/** @returns The rewards epochs the check saw clear (L5), oldest first. */
export function readClearEpochs(
  store: KeyStore,
  pubkey: string,
): readonly number[] {
  const value = readMap(store, CLEAR_EPOCHS_KEY)[pubkey];
  return Array.isArray(value) && value.every(isCount)
    ? (value as number[])
    : [];
}

export function writeClearEpochs(
  store: KeyStore,
  pubkey: string,
  epochs: readonly number[],
): void {
  setInMap(store, CLEAR_EPOCHS_KEY, { [pubkey]: [...epochs] });
}
