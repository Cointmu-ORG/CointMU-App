/**
 * What creating and importing a key share: one key per install (N14), and a
 * new random password for every keystore the app writes (N8, V4).
 */
import type { IKeystore } from "@chainsafe/bls-keystore";
import { pubkeyOf } from "./keyFiles";
import { type KeyStore, readKeyRecord } from "./keyRecord";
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

/**
 * @throws ValidatorKeyError KEY_EXISTS when this install has a key, whatever
 *   its state.
 */
export function assertNoKey(vault: Pick<KeyVault, "store">): void {
  if (readKeyRecord(vault.store) === null) return;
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
