/**
 * EIP-2335 keystores (docs/node-architecture-2.0.md 3.1). Encryption is
 * @chainsafe/bls-keystore; the app passes scrypt explicitly and checks every
 * result against blst, because `create()` never checks the public key.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  create,
  decrypt,
  type IKeystore,
  type IScryptKdfModule,
  validateKeystore,
} from "@chainsafe/bls-keystore";
import { SecretKey } from "@chainsafe/blst";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

/** The KDF ethstaker-deposit-cli uses; the library default is PBKDF2. */
export const KEYSTORE_SCRYPT_PARAMS = {
  n: 262144,
  r: 8,
  p: 1,
  dklen: 32,
} as const;

const SALT_BYTES = 32;
// bls-keystore 3.1.0 throws exactly this when the checksum does not match.
const LIBRARY_WRONG_PASSWORD_MESSAGE = "Invalid password";

export interface KeystoreInput {
  readonly secret: Uint8Array;
  readonly password: string;
  /** EIP-2334 path the secret was derived on. */
  readonly path: string;
}

/** Lets a test substitute a faulty library `create`. */
export interface KeystoreDeps {
  readonly create: typeof create;
}

/**
 * @returns The 48-byte compressed BLS public key of `secret`, by blst.
 * @throws ValidatorKeyError INVALID_INPUT if `secret` is not a BLS secret key.
 */
export function publicKeyOf(secret: Uint8Array): Uint8Array {
  try {
    return SecretKey.fromBytes(secret).toPublicKey().toBytes();
  } catch (error) {
    const invalid = new ValidatorKeyError(
      ValidatorKeyErrorCode.INVALID_INPUT,
      "Not a valid BLS secret key",
    );
    invalid.cause = error;
    throw invalid;
  }
}

/**
 * Encrypts `secret` with scrypt, then decrypts the result and compares it
 * and its public key with blst before returning it. Writes nothing.
 * @throws ValidatorKeyError KEYSTORE_MISMATCH if the library result differs;
 *   INVALID_INPUT for a bad secret.
 */
export async function createVerifiedKeystore(
  input: KeystoreInput,
  deps: KeystoreDeps = { create },
): Promise<IKeystore> {
  const pubkey = publicKeyOf(input.secret);
  const kdf: Pick<IScryptKdfModule, "function" | "params"> = {
    function: "scrypt",
    params: {
      ...KEYSTORE_SCRYPT_PARAMS,
      salt: randomBytes(SALT_BYTES).toString("hex"),
    },
  };
  const keystore = await deps.create(
    input.password,
    input.secret,
    pubkey,
    input.path,
    null,
    kdf,
  );
  // decryptKeystore also checks the keystore's pubkey against its secret.
  const decrypted = await decryptKeystore(keystore, input.password);
  const isSame = bytesEqual(decrypted, input.secret);
  decrypted.fill(0);
  if (!isSame) {
    throw mismatch("New keystore does not decrypt to the secret key");
  }
  return keystore;
}

/**
 * @returns The secret key of an EIP-2335 keystore, after checking that its
 *   blst public key equals the keystore's `pubkey`.
 * @throws ValidatorKeyError INVALID_INPUT (not a keystore), WRONG_PASSWORD,
 *   KEYSTORE_MISMATCH.
 */
export async function decryptKeystore(
  keystore: unknown,
  password: string,
): Promise<Uint8Array> {
  const checked = asKeystore(keystore);
  let secret: Uint8Array;
  try {
    secret = await decrypt(checked, password);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === LIBRARY_WRONG_PASSWORD_MESSAGE
    ) {
      throw new ValidatorKeyError(
        ValidatorKeyErrorCode.WRONG_PASSWORD,
        "Wrong keystore password",
      );
    }
    throw error;
  }
  let isMatch = false;
  try {
    const pubkey = Buffer.from(publicKeyOf(secret)).toString("hex");
    isMatch = pubkey === checked.pubkey.toLowerCase();
  } finally {
    if (!isMatch) secret.fill(0);
  }
  if (!isMatch) throw mismatch("Keystore secret does not match its public key");
  return secret;
}

function asKeystore(value: unknown): IKeystore {
  try {
    validateKeystore(value);
    return value;
  } catch (error) {
    const invalid = new ValidatorKeyError(
      ValidatorKeyErrorCode.INVALID_INPUT,
      "Not an EIP-2335 keystore",
    );
    invalid.cause = error;
    throw invalid;
  }
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

function mismatch(message: string): ValidatorKeyError {
  return new ValidatorKeyError(
    ValidatorKeyErrorCode.KEYSTORE_MISMATCH,
    message,
  );
}
