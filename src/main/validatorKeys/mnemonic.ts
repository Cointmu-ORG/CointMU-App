/**
 * Validator mnemonic and signing key (docs/node-architecture-2.0.md 3.1, N7).
 * Derivation is @chainsafe/bls-keygen (EIP-2333 on the EIP-2334 path); the
 * app only picks the path and checks the inputs.
 */
import { randomBytes } from "node:crypto";
import { deriveKeyFromMnemonic } from "@chainsafe/bls-keygen";
import { Mnemonic } from "ethers";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

/** 32 bytes of entropy give a 24-word BIP-39 mnemonic. */
const MNEMONIC_ENTROPY_BYTES = 32;
const MNEMONIC_WORD_COUNT = 24;

/** @returns A new 24-word validator mnemonic. Never store or log it. */
export function generateValidatorMnemonic(): string {
  return Mnemonic.fromEntropy(randomBytes(MNEMONIC_ENTROPY_BYTES)).phrase;
}

/**
 * @returns The EIP-2334 signing key path of validator `index`.
 * @throws ValidatorKeyError INVALID_INPUT for a negative or non-integer index.
 */
export function signingKeyPath(index: number): string {
  if (!Number.isSafeInteger(index) || index < 0) {
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.INVALID_INPUT,
      `Validator index must be a non-negative integer, got ${index}`,
    );
  }
  return `m/12381/3600/${index}/0/0`;
}

/**
 * @returns The 32-byte signing secret key of validator `index`.
 * @throws ValidatorKeyError INVALID_MNEMONIC unless the phrase is a valid
 *   24-word English mnemonic; INVALID_INPUT for a bad index.
 */
export function deriveSigningKey(mnemonic: string, index: number): Uint8Array {
  const path = signingKeyPath(index);
  if (mnemonic.trim().split(/\s+/).length !== MNEMONIC_WORD_COUNT) {
    throw invalidMnemonic();
  }
  try {
    return deriveKeyFromMnemonic(mnemonic, path);
  } catch (error) {
    throw invalidMnemonic(error);
  }
}

function invalidMnemonic(cause?: unknown): ValidatorKeyError {
  const error = new ValidatorKeyError(
    ValidatorKeyErrorCode.INVALID_MNEMONIC,
    "Not a valid 24-word validator mnemonic",
  );
  if (cause !== undefined) error.cause = cause;
  return error;
}
