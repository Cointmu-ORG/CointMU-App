import { join } from "node:path";
import { safeStorage } from "electron";
import { nodeRoot } from "../geth/process/networkConfig";
import type { KeyStore } from "./keyRecord";
import type { KeyVault } from "./keyVault";

/** The fallback password file (N8), outside the folders Nimbus reads. */
const PASSWORD_FILE = "validator-password";

/**
 * @param store - The settings store.
 * @returns This install's key vault.
 */
export function appKeyVault(store: KeyStore): KeyVault {
  const root = nodeRoot();
  return {
    store,
    nodeRoot: root,
    passwords: {
      safe: safeStorage,
      platform: process.platform,
      filePath: join(root, PASSWORD_FILE),
    },
    now: Date.now,
  };
}
