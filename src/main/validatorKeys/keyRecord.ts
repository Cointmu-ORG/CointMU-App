/**
 * What the settings store knows about this install's one validator key (N14).
 * The generic settings IPC refuses every `validator` key, so only main reads
 * and writes these.
 */
import {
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

function readKeyStates(store: KeyStore): Record<string, unknown> {
  const stored = store.get(KEY_STATES_KEY);
  return typeof stored === "object" && stored !== null && !Array.isArray(stored)
    ? { ...(stored as Record<string, unknown>) }
    : {};
}

/** Sets one state for every given key and keeps the others. */
export function setKeyStates(
  store: KeyStore,
  pubkeys: readonly string[],
  state: ValidatorKeyState,
): void {
  const states = readKeyStates(store);
  for (const pubkey of pubkeys) states[pubkey] = state;
  store.set(KEY_STATES_KEY, states);
}

/** @returns The key's state; a missing or unknown one counts as blocked. */
export function readKeyState(
  store: KeyStore,
  pubkey: string,
): ValidatorKeyState {
  const state = readKeyStates(store)[pubkey];
  return isOneOf(ValidatorKeyState, state)
    ? (state as ValidatorKeyState)
    : ValidatorKeyState.BLOCKED;
}
