/**
 * The keystore password at rest (docs/node-architecture-2.0.md 3.1, N8):
 * Electron safeStorage, or a 0600 file where the system has no keychain.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { SafeStorage } from "electron";
import { PasswordStorage } from "../../bridge/validator-keys";
import { writeOwnerOnlyFile } from "../node/nodeFiles";
import type { ValidatorKeyRecord } from "./keyRecord";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

const PASSWORD_BYTES = 32;
/** basic_text encrypts with a fixed key; unknown has not chosen a keyring. */
const WEAK_LINUX_BACKENDS: readonly string[] = ["basic_text", "unknown"];

export type SafeStorageLike = Pick<
  SafeStorage,
  | "isEncryptionAvailable"
  | "encryptString"
  | "decryptString"
  | "getSelectedStorageBackend"
>;

export interface PasswordStoreDeps {
  readonly safe: SafeStorageLike;
  readonly platform: NodeJS.Platform;
  /** The fallback file; Nimbus never reads it. */
  readonly filePath: string;
}

export type StoredPassword = Pick<
  ValidatorKeyRecord,
  "passwordStorage" | "encryptedPassword"
>;

/** @returns A new random keystore password. */
export function generatePassword(): string {
  return randomBytes(PASSWORD_BYTES).toString("hex");
}

/**
 * @returns safeStorage, unless it has no key or (Linux without a keyring)
 *   only Chromium's hard-coded one, which protects nothing.
 */
export function choosePasswordStorage(
  safe: SafeStorageLike,
  platform: NodeJS.Platform,
): PasswordStorage {
  const isWeak =
    platform === "linux" &&
    WEAK_LINUX_BACKENDS.includes(safe.getSelectedStorageBackend());
  return safe.isEncryptionAvailable() && !isWeak
    ? PasswordStorage.SAFE_STORAGE
    : PasswordStorage.FILE;
}

/** Saves the password; the result goes into the key record. */
export async function savePassword(
  deps: PasswordStoreDeps,
  password: string,
): Promise<StoredPassword> {
  const passwordStorage = choosePasswordStorage(deps.safe, deps.platform);
  if (passwordStorage === PasswordStorage.SAFE_STORAGE) {
    const encrypted = deps.safe.encryptString(password);
    return { passwordStorage, encryptedPassword: encrypted.toString("base64") };
  }
  // Light mode alone never creates the node folder.
  await mkdir(dirname(deps.filePath), { recursive: true });
  await writeOwnerOnlyFile(deps.filePath, password);
  return { passwordStorage, encryptedPassword: null };
}

/**
 * @returns The password of the recorded key.
 * @throws ValidatorKeyError PASSWORD_UNAVAILABLE when the keychain refuses or
 *   the file is gone.
 */
export async function loadPassword(
  deps: PasswordStoreDeps,
  stored: StoredPassword,
): Promise<string> {
  try {
    if (stored.encryptedPassword === null) {
      return await readFile(deps.filePath, "utf8");
    }
    return deps.safe.decryptString(
      Buffer.from(stored.encryptedPassword, "base64"),
    );
  } catch (error) {
    const unavailable = new ValidatorKeyError(
      ValidatorKeyErrorCode.PASSWORD_UNAVAILABLE,
      "The validator key password could not be read back",
    );
    unavailable.cause = error;
    throw unavailable;
  }
}
