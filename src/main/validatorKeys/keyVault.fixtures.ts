import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { KeyVault } from "./keyVault";

export const TEST_NOW_MS = 1_800_000_000_000;
/** The keystore tests run the real scrypt, several times each. */
export const SCRYPT_TEST_TIMEOUT_MS = 60_000;

/** A vault in a new temporary folder, with an in-memory store and keychain. */
export async function temporaryVault(): Promise<KeyVault> {
  const nodeRoot = await mkdtemp(join(tmpdir(), "cointmu-vault-"));
  const values = new Map<string, unknown>();
  return {
    nodeRoot,
    now: () => TEST_NOW_MS,
    store: {
      get: (key) => values.get(key),
      set: (key, value) => void values.set(key, value),
    },
    passwords: {
      platform: "darwin",
      filePath: join(nodeRoot, "validator-password"),
      safe: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => "unknown",
        encryptString: (text) => Buffer.from(text).reverse(),
        decryptString: (bytes) => Buffer.from(bytes).reverse().toString(),
      },
    },
  };
}
