/**
 * The 32 CMU deposit of this install's validator key
 * (docs/node-architecture-2.0.md 3.2). Main builds and checks it, the wallet
 * signs it, and main checks the signed transaction before it sends it.
 */
import type { ValidatorKeyResult } from "./validator-keys";

/** Every 2.0 deposit is exactly 32 CMU. */
export const DEPOSIT_CMU = 32;

/** The only call of the deposit contract the app makes. */
export const DEPOSIT_FUNCTION =
  "function deposit(bytes pubkey, bytes withdrawal_credentials, bytes signature, bytes32 deposit_data_root) payable";

/** N6: the withdrawal credentials' prefix byte. */
export const WithdrawalKind = {
  /** Rewards above 32 CMU go to the wallet on their own. */
  SWEEP: "0x01",
  /** Rewards stay in the stake (advanced). */
  COMPOUNDING: "0x02",
} as const;
export type WithdrawalKind =
  (typeof WithdrawalKind)[keyof typeof WithdrawalKind];

export const DepositState = {
  NOT_SENT: "not-sent",
  /** Sent, not mined yet, or no server can say. */
  PENDING: "pending",
  /** Mined; the beacon chain shows the validator soon after. */
  INCLUDED: "included",
} as const;
export type DepositState = (typeof DepositState)[keyof typeof DepositState];

/** A checked deposit, ready for the wallet to sign. */
export interface PreparedDeposit {
  readonly pubkey: string;
  readonly kind: WithdrawalKind;
  /** The active wallet address; it must also sign. */
  readonly withdrawalAddress: string;
  readonly transaction: {
    /** The profile's deposit contract. */
    readonly to: string;
    /** Wei, as a decimal string. */
    readonly value: string;
    readonly data: string;
  };
}

type Answer<T> = Promise<ValidatorKeyResult<T>>;

/** `window.api.validatorDeposit`. */
export interface ValidatorDepositApi {
  getState: () => Answer<DepositState>;
  prepare: (kind: WithdrawalKind) => Answer<PreparedDeposit>;
  /**
   * @param signedTransaction - The prepared transaction, signed by the wallet.
   * @returns The transaction hash.
   */
  submit: (signedTransaction: string) => Answer<string>;
  cancel: () => Answer<void>;
}
