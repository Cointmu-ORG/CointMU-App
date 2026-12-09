/** Why a validator key operation was refused. Messages never carry key material. */
export const ValidatorKeyErrorCode = {
  /** Not a valid 24-word BIP-39 English mnemonic. */
  INVALID_MNEMONIC: "INVALID_MNEMONIC",
  /** A library result disagrees with blst (public key or decrypted secret). */
  KEYSTORE_MISMATCH: "KEYSTORE_MISMATCH",
  WRONG_PASSWORD: "WRONG_PASSWORD",
  /** A malformed argument: index, address, fork version, keystore shape. */
  INVALID_INPUT: "INVALID_INPUT",
} as const;

export type ValidatorKeyErrorCode =
  (typeof ValidatorKeyErrorCode)[keyof typeof ValidatorKeyErrorCode];

/** A validator key failure; `code` says which. */
export class ValidatorKeyError extends Error {
  readonly code: ValidatorKeyErrorCode;

  constructor(code: ValidatorKeyErrorCode, message: string) {
    super(message);
    this.name = "ValidatorKeyError";
    this.code = code;
  }
}
