/** Why a validator key operation was refused. Messages never carry key material. */
export const ValidatorKeyErrorCode = {
  /** Not a valid 24-word BIP-39 English mnemonic. */
  INVALID_MNEMONIC: "INVALID_MNEMONIC",
  /** A library result disagrees with blst (public key or decrypted secret). */
  KEYSTORE_MISMATCH: "KEYSTORE_MISMATCH",
  WRONG_PASSWORD: "WRONG_PASSWORD",
  /** A malformed argument: index, address, fork version, keystore shape. */
  INVALID_INPUT: "INVALID_INPUT",
  /** The keychain or the password file did not give the password back. */
  PASSWORD_UNAVAILABLE: "PASSWORD_UNAVAILABLE",
  /** This install already has its one validator key (N14). */
  KEY_EXISTS: "KEY_EXISTS",
  /** No key creation is open: it ended, was cancelled or timed out. */
  NO_SESSION: "NO_SESSION",
  /** The 3-word check failed; nothing was written. */
  CHECK_FAILED: "CHECK_FAILED",
  /** Not an EIP-3076 file of this key on this network. */
  INVALID_SLASHING_FILE: "INVALID_SLASHING_FILE",
  /** The network has no chain parameters yet. */
  UNSUPPORTED_NETWORK: "UNSUPPORTED_NETWORK",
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
