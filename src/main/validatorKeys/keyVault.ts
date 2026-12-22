/**
 * What creating and importing a key share: one key per install (N14), and a
 * new random password for every keystore the app writes (N8, V4).
 */
import type { IKeystore } from "@chainsafe/bls-keystore";
import { pubkeyOf } from "./keyFiles";
import { ValidatorKeyState } from "../../bridge/validator-keys";
import { type KeyStore, readKeyRecord, readKeyState } from "./keyRecord";
import { createVerifiedKeystore } from "./keystore";
import { generatePassword, type PasswordStoreDeps } from "./passwordStore";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

export interface KeyVault {
  readonly store: KeyStore;
  /** `<userData>/node`. */
  readonly nodeRoot: string;
  readonly passwords: PasswordStoreDeps;
  readonly now: () => number;
}

export interface SealedKey {
  readonly keystore: IKeystore;
  readonly pubkey: string;
  readonly password: string;
}

/** A key that can never run here again does not count against N14 (L13). */
const GONE_STATES: ReadonlySet<ValidatorKeyState> = new Set([
  ValidatorKeyState.MOVED_OUT,
  ValidatorKeyState.EXITED,
]);

/**
 * @throws ValidatorKeyError KEY_EXISTS when this install has a key that can
 *   still run: any state but moved-out or exited.
 */
export function assertNoKey(vault: Pick<KeyVault, "store">): void {
  const record = readKeyRecord(vault.store);
  if (record === null) return;
  if (GONE_STATES.has(readKeyState(vault.store, record.pubkey))) return;
  throw new ValidatorKeyError(
    ValidatorKeyErrorCode.KEY_EXISTS,
    "This install already has a validator key",
  );
}

/** Encrypts the secret with a new random password, then zeroes the secret. */
export async function sealKey(
  secret: Uint8Array,
  path: string,
): Promise<SealedKey> {
  const password = generatePassword();
  try {
    const keystore = await createVerifiedKeystore({ secret, password, path });
    return { keystore, pubkey: pubkeyOf(keystore), password };
  } finally {
    secret.fill(0);
  }
}
