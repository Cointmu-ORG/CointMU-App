import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A stand-in Nimbus that exits at once with `code`: Node itself runs a
 * one-line script, so the same fixture works on Windows, Linux and macOS.
 * @param code - The exit code.
 * @returns The binary and arguments to spawn.
 */
export function fakeNimbusExiting(code: number): {
  binaryPath: string;
  args: string[];
} {
  return {
    binaryPath: process.execPath,
    args: ["-e", `process.exit(${code})`],
  };
}

// Shaped like a BLS public key (48 bytes); not a real validator.
export const FIXTURE_PUBKEY = "0x" + "ab".repeat(48);

/** What Nimbus v26.11.2 itself writes into validators/ on every start. */
export const SLASHING_DB_FILES: readonly string[] = [
  "slashing_protection.sqlite3",
  "slashing_protection.sqlite3-shm",
  "slashing_protection.sqlite3-wal",
];

/**
 * Writes Nimbus's own slashing protection database into validators/.
 * @param nimbusDataDir - The Nimbus --data-dir.
 */
export function writeSlashingDb(nimbusDataDir: string): void {
  const validators = join(nimbusDataDir, "validators");
  mkdirSync(validators, { recursive: true });
  for (const name of SLASHING_DB_FILES) {
    writeFileSync(join(validators, name), "fixture");
  }
}

/**
 * Lays out one validator the way Nimbus keeps it (doc 2.3):
 * `<nimbus>/validators/<pubkey>/keystore.json` and `<nimbus>/secrets/<pubkey>`.
 * @param nimbusDataDir - The Nimbus --data-dir.
 * @param pubkey - The key's folder and file name.
 */
export function writeFixtureKey(
  nimbusDataDir: string,
  pubkey: string = FIXTURE_PUBKEY,
): void {
  const keyDir = join(nimbusDataDir, "validators", pubkey);
  mkdirSync(keyDir, { recursive: true });
  mkdirSync(join(nimbusDataDir, "secrets"), { recursive: true });
  writeFileSync(join(keyDir, "keystore.json"), '{"pubkey":"fixture"}');
  writeFileSync(join(nimbusDataDir, "secrets", pubkey), "fixture-password");
}
