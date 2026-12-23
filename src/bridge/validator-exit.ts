/**
 * Ending a validator (docs/node-architecture-2.0.md 3.5): with its key, or
 * with the wallet its balance goes to when the key is lost.
 */
import type { ValidatorKeyResult } from "./validator-keys";

/** A call main built; the wallet only signs it. */
export interface PreparedCall {
  readonly to: string;
  /** Wei, as a decimal string. */
  readonly value: string;
  readonly data: string;
}

/** A checked EIP-7002 exit request, ready for the wallet to sign. */
export interface PreparedWalletExit {
  /** Decimal validator index. */
  readonly index: string;
  readonly pubkey: string;
  /** The active wallet address; it must also sign. */
  readonly withdrawalAddress: string;
  readonly transaction: PreparedCall;
}

type Answer<T> = Promise<ValidatorKeyResult<T>>;

/** `window.api.validatorExit`. */
export interface ValidatorExitApi {
  /**
   * Signs the exit of this install's key and sends it.
   * @param index - The validator index the user typed.
   */
  submit: (index: string) => Answer<void>;
  /** @param index - The validator to exit with the wallet. */
  prepareWallet: (index: string) => Answer<PreparedWalletExit>;
  /**
   * @param signedTransaction - The prepared call, signed by the wallet.
   * @returns The transaction hash.
   */
  submitWallet: (signedTransaction: string) => Answer<string>;
  cancelWallet: () => Answer<void>;
}
