/**
 * The validator key of this install as main shows it to the renderer
 * (docs/node-architecture-2.0.md 3.1). No type here carries a secret, except
 * CreateKeyDisplay: the one time the mnemonic is shown.
 */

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

/** Key states of phase 12; phase 14 owns the rest of the state machine. */
export const ValidatorKeyState = {
  ACTIVE_HERE: "active-here",
  /** Doppelganger exit (R9): the key was moved to hold/. */
  BLOCKED: "blocked",
  /** Imported, in hold/, until phase 14's checks release it. */
  IMPORTED_HELD: "imported-held",
} as const;
export type ValidatorKeyState =
  (typeof ValidatorKeyState)[keyof typeof ValidatorKeyState];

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
}

export interface ValidatorKeySummary {
  readonly key: ValidatorKeyInfo | null;
  /** False on a network without chain parameters (mainnet today). */
  readonly isSupported: boolean;
  /** How long 2 epochs last on this network, in minutes; 0 if unsupported. */
  readonly noSigningMinutes: number;
}
