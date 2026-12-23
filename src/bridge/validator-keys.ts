/**
 * The validator key of this install as main shows it to the renderer
 * (docs/node-architecture-2.0.md 3.1). No type here carries a secret, except
 * CreateKeyDisplay: the one time the mnemonic is shown.
 */

import type { DialogText } from "./types";

/** Where the key came from. */
export const KeyOrigin = {
  CREATED: "created",
  IMPORTED: "imported",
} as const;
export type KeyOrigin = (typeof KeyOrigin)[keyof typeof KeyOrigin];

/** Where the keystore password is kept (N8). */
export const PasswordStorage = {
  SAFE_STORAGE: "safe-storage",
  /** A 0600 file, when the system has no keychain. */
  FILE: "file",
} as const;
export type PasswordStorage =
  (typeof PasswordStorage)[keyof typeof PasswordStorage];

/** What is known about the key's signing history. */
export const SlashingProtection = {
  NEW_KEY: "new-key",
  FILE: "file",
  /** No file: the user confirmed no signature in the last 2 epochs. */
  CONFIRMED_NONE: "confirmed-none",
} as const;
export type SlashingProtection =
  (typeof SlashingProtection)[keyof typeof SlashingProtection];

/** The key's state in the store (design 3.3, phase 14 ruling L1). */
export const ValidatorKeyState = {
  ACTIVE_HERE: "active-here",
  /** In hold/ until the liveness check releases it (HoldReason says why). */
  HELD: "held",
  /** Live elsewhere (the liveness check or exit 129); the user must act. */
  BLOCKED: "blocked",
  /** Moved to another install with its slashing data. */
  MOVED_OUT: "moved-out",
  /** The chain says the validator has exited. */
  EXITED: "exited",
} as const;
export type ValidatorKeyState =
  (typeof ValidatorKeyState)[keyof typeof ValidatorKeyState];

/** Why a key is held. */
export const HoldReason = {
  /** Imported; waits for the check (3.1). */
  IMPORTED: "imported",
  /** Fewer than two gateways answered the check. */
  UNCHECKED: "unchecked",
  /** An older Nimbus of this app could not be confirmed stopped. */
  ORPHAN: "orphan",
  /** The user said the other machine is stopped; waits for the check. */
  RECHECK: "recheck",
} as const;
export type HoldReason = (typeof HoldReason)[keyof typeof HoldReason];

/** What the validator does now, for the node card and the tray (L10). */
export const ValidatorRunState = {
  /** No key runs here: none, or full mode is off. */
  NONE: "none",
  WAITING_FOR_SYNC: "waiting-for-sync",
  /** Nimbus listens before it attests or proposes (N10). */
  DOPPELGANGER: "doppelganger",
  ACTIVE: "active",
  HELD: "held",
  BLOCKED: "blocked",
  MOVED_OUT: "moved-out",
  EXITED: "exited",
} as const;
export type ValidatorRunState =
  (typeof ValidatorRunState)[keyof typeof ValidatorRunState];

const RUNNING_STATES: ReadonlySet<ValidatorRunState | null> = new Set([
  ValidatorRunState.WAITING_FOR_SYNC,
  ValidatorRunState.DOPPELGANGER,
  ValidatorRunState.ACTIVE,
]);

/**
 * @param state - The run state; null without a key.
 * @returns True while the key is loaded or about to load here, so that a quit
 *   or a sleep costs duties (phase 15 O1).
 */
export function isValidatorRunning(state: ValidatorRunState | null): boolean {
  return RUNNING_STATES.has(state);
}

/** The single display of a new mnemonic. Never store or log it. */
export interface CreateKeyDisplay {
  readonly words: readonly string[];
  /** Zero-based positions of the words the user types back. */
  readonly checkPositions: readonly number[];
}

/** The key as the renderer may see it. */
export interface ValidatorKeyInfo {
  readonly pubkey: string;
  readonly origin: KeyOrigin;
  readonly state: ValidatorKeyState;
  readonly passwordStorage: PasswordStorage;
  readonly slashingProtection: SlashingProtection;
  /** When this install last sent the key's exit; null = never (phase 16 E4). */
  readonly exitSentAtMs: number | null;
}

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
  /** This install has no validator key. */
  NO_KEY: "NO_KEY",
  /** No key creation is open: it ended, was cancelled or timed out. */
  NO_SESSION: "NO_SESSION",
  /** The 3-word check failed; nothing was written. */
  CHECK_FAILED: "CHECK_FAILED",
  /** Not an EIP-3076 file of this key on this network. */
  INVALID_SLASHING_FILE: "INVALID_SLASHING_FILE",
  /** The key was imported without a file, so its history is not known. */
  NO_SLASHING_HISTORY: "NO_SLASHING_HISTORY",
  /** Nimbus did not export its slashing protection. */
  EXPORT_FAILED: "EXPORT_FAILED",
  /** The network has no chain parameters yet. */
  UNSUPPORTED_NETWORK: "UNSUPPORTED_NETWORK",
  /** The key is held or blocked, so a deposit for it would stay offline. */
  KEY_NOT_ACTIVE: "KEY_NOT_ACTIVE",
  /** No wallet account is selected to pay and to withdraw to. */
  NO_WALLET: "NO_WALLET",
  /** A deposit for this key was sent already. */
  DEPOSIT_SENT: "DEPOSIT_SENT",
  /** Two servers (or the local node) could not check the deposit. */
  DEPOSIT_UNCHECKED: "DEPOSIT_UNCHECKED",
  /** A server names another deposit contract than the profile. */
  DEPOSIT_CONTRACT_MISMATCH: "DEPOSIT_CONTRACT_MISMATCH",
  /** The chain already has a validator or a pending deposit of this key. */
  ALREADY_ON_CHAIN: "ALREADY_ON_CHAIN",
  /** The built deposit failed one of checks 1-6 (design 3.2). */
  DEPOSIT_DATA_INVALID: "DEPOSIT_DATA_INVALID",
  /** No prepared deposit: it was cancelled or the window closed. */
  DEPOSIT_EXPIRED: "DEPOSIT_EXPIRED",
  /** The signed transaction is not the prepared deposit. */
  DEPOSIT_TX_MISMATCH: "DEPOSIT_TX_MISMATCH",
  /** The user declined the native confirmation. */
  DEPOSIT_DECLINED: "DEPOSIT_DECLINED",
  /** The network refused the transaction; nothing was sent. */
  BROADCAST_FAILED: "BROADCAST_FAILED",
  /** No server answered the broadcast, so it may or may not be sent. */
  BROADCAST_UNKNOWN: "BROADCAST_UNKNOWN",
  /** The move-out password is shorter than 8 characters (phase 14 L12). */
  PASSWORD_TOO_SHORT: "PASSWORD_TOO_SHORT",
  /** A full-mode start runs; the key cannot move now. */
  NODE_STARTING: "NODE_STARTING",
  /** Nimbus did not give the key up; it stays here, unchanged. */
  MOVE_OUT_FAILED: "MOVE_OUT_FAILED",
  /** The picked folder has a file of that name; nothing was written. */
  FILE_EXISTS: "FILE_EXISTS",
  /** A moved-out key comes back only with a newer slashing file (L13). */
  NEEDS_NEWER_SLASHING: "NEEDS_NEWER_SLASHING",
  /** No server says what the validator is, or two disagree (phase 16 E2). */
  EXIT_UNCHECKED: "EXIT_UNCHECKED",
  /** Not an active validator: unknown, pending, or leaving already. */
  EXIT_NOT_ACTIVE: "EXIT_NOT_ACTIVE",
  /** Active for less than SHARD_COMMITTEE_PERIOD. */
  EXIT_TOO_EARLY: "EXIT_TOO_EARLY",
  /** The typed index is not this key's validator. */
  EXIT_INDEX_MISMATCH: "EXIT_INDEX_MISMATCH",
  /** The user declined the native confirmation. */
  EXIT_DECLINED: "EXIT_DECLINED",
  /** No server took the exit, or the network refused the request. */
  EXIT_REFUSED: "EXIT_REFUSED",
  /** No server answered the exit request, so it may or may not be sent. */
  EXIT_UNKNOWN: "EXIT_UNKNOWN",
  /** The active wallet is not the validator's withdrawal address. */
  EXIT_WRONG_WALLET: "EXIT_WRONG_WALLET",
  /** The chain has no withdrawal request contract, or its fee is too high. */
  EXIT_UNAVAILABLE: "EXIT_UNAVAILABLE",
  /** No prepared exit request: it was cancelled or the window closed. */
  EXIT_EXPIRED: "EXIT_EXPIRED",
  /** The signed transaction is not the prepared exit request. */
  EXIT_TX_MISMATCH: "EXIT_TX_MISMATCH",
  /** Anything else; the log says more. */
  UNKNOWN: "UNKNOWN",
} as const;
export type ValidatorKeyErrorCode =
  (typeof ValidatorKeyErrorCode)[keyof typeof ValidatorKeyErrorCode];

/** Every validator IPC answer: a failure crosses as its code only. */
export type ValidatorKeyResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: ValidatorKeyErrorCode };

export interface ImportRequest {
  /** The password of the picked keystore. */
  readonly password: string;
  /** The user confirmed there is no slashing protection file. */
  readonly isWithoutSlashingFile: boolean;
}

export interface ValidatorKeySummary {
  readonly key: ValidatorKeyInfo | null;
  /** False on a network without chain parameters (mainnet today). */
  readonly isSupported: boolean;
  /** How long 2 epochs last on this network, in minutes; 0 if unsupported. */
  readonly noSigningMinutes: number;
}

type Answer<T> = Promise<ValidatorKeyResult<T>>;

/** `window.api.validatorKeys`. The file dialogs open in main. */
export interface ValidatorKeysApi {
  getSummary: () => Answer<ValidatorKeySummary>;
  beginCreate: () => Answer<CreateKeyDisplay>;
  /** @returns The new public key. */
  confirmCreate: (answers: readonly string[]) => Answer<string>;
  cancelCreate: () => Answer<void>;
  /** @returns The picked keystore's public key; null when none was picked. */
  pickKeystore: (dialogText: DialogText) => Answer<string | null>;
  /** @returns Whether a file was picked. */
  pickSlashingFile: (dialogText: DialogText) => Answer<boolean>;
  /** @returns The imported public key. */
  importKey: (request: ImportRequest) => Answer<string>;
  cancelImport: () => Answer<void>;
  /** @returns Whether the file was saved. */
  exportSlashing: (dialogText: DialogText) => Answer<boolean>;
  /** @returns The run state; null without a key. */
  getRunState: () => Promise<ValidatorRunState | null>;
  /** @returns Stops listening. */
  onRunState: (
    callback: (state: ValidatorRunState | null) => void,
  ) => () => void;
  /** @returns How long the computer slept while the validator ran, in ms; once. */
  takeSleepMs: () => Promise<number | null>;
  /** A sleep waits to be taken. @returns Stops listening. */
  onSleepReport: (callback: () => void) => () => void;
  /** The blocked alert's "I stopped the other one": the key waits held. */
  confirmOtherStopped: () => Answer<void>;
  /**
   * Moves the key to another install (phase 14 L12).
   * @returns False when the user closed the folder dialog.
   */
  moveOut: (request: MoveOutRequest) => Answer<boolean>;
}

export interface MoveOutRequest {
  /** Encrypts the written keystore; at least 8 characters. */
  readonly password: string;
  readonly dialogText: DialogText;
}
