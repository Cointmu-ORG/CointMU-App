/**
 * The validator key's files under `<userData>/node` (design 2.3): the
 * keystore Nimbus loads, the keystore in hold/ it never reads, and the
 * password file that exists only while Nimbus loads the key (3.1).
 */
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { IKeystore } from "@chainsafe/bls-keystore";
import { makeOwnerOnlyDirs, writeOwnerOnlyFile } from "../node/nodeFiles";
import { PUBKEY_PATTERN } from "./keyRecord";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

const KEYSTORE_FILE = "keystore.json";
const REMOTE_KEYSTORE_FILE = "remote_keystore.json";
const SLASHING_FILE = "slashing_protection.json";
const ERROR_NOT_FOUND = "ENOENT";

/** The key's folder name for Nimbus; also keeps any other text out of a path. */
function folderName(pubkey: string): string {
  if (!PUBKEY_PATTERN.test(pubkey)) {
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.INVALID_INPUT,
      "Not a BLS public key",
    );
  }
  return pubkey;
}

/** @returns `0x` + the keystore's public key, as Nimbus and the store name it. */
export function pubkeyOf(keystore: IKeystore): string {
  return folderName(`0x${keystore.pubkey.toLowerCase().replace(/^0x/, "")}`);
}

async function listIfExists(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === ERROR_NOT_FOUND) return [];
    throw err;
  }
}

/**
 * Writes the keystore where Nimbus loads it at its next start.
 * @param root - The node root, `<userData>/node`.
 * @throws ValidatorKeyError KEY_EXISTS instead of replacing a keystore.
 */
export async function writeActiveKeystore(
  root: string,
  keystore: IKeystore,
): Promise<void> {
  const name = pubkeyOf(keystore);
  const nimbusDir = join(root, "nimbus");
  const validators = join(nimbusDir, "validators");
  if ((await listIfExists(validators)).includes(name)) {
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.KEY_EXISTS,
      "This validator key is already on this install",
    );
  }
  const folder = join(validators, name);
  await makeOwnerOnlyDirs([nimbusDir, validators, folder]);
  await writeOwnerOnlyFile(
    join(folder, KEYSTORE_FILE),
    JSON.stringify(keystore),
  );
}

/**
 * @param root - The node root, `<userData>/node`.
 * @returns The parsed keystore Nimbus loads for the key; decryptKeystore
 *   checks its shape.
 */
export async function readActiveKeystore(
  root: string,
  pubkey: string,
): Promise<unknown> {
  const folder = join(root, "nimbus", "validators", folderName(pubkey));
  return JSON.parse(await readFile(join(folder, KEYSTORE_FILE), "utf8"));
}

/**
 * @param root - The node root, `<userData>/node`.
 * @returns Whether the key's folder has a remote signer file. Nimbus v26.11.2
 *   loads it without a password, also when it names another key.
 */
export async function hasRemoteKeystore(
  root: string,
  pubkey: string,
): Promise<boolean> {
  const folder = join(root, "nimbus", "validators", folderName(pubkey));
  return (await listIfExists(folder)).includes(REMOTE_KEYSTORE_FILE);
}

/**
 * Writes an imported keystore to hold/, laid out like a key the exit-129 path
 * holds (nimbusExit.ts), with its EIP-3076 file next to it for phase 14.
 * @param root - The node root, `<userData>/node`.
 * @param held - The time that names the folder, and the slashing file if any.
 */
export async function writeHeldKeystore(
  root: string,
  keystore: IKeystore,
  held: { readonly nowMs: number; readonly slashingJson: string | null },
): Promise<void> {
  const holdDir = join(root, "hold");
  const folder = join(holdDir, `${pubkeyOf(keystore)}-${held.nowMs}`);
  const validator = join(folder, "validator");
  await makeOwnerOnlyDirs([holdDir, folder, validator]);
  if (held.slashingJson !== null) {
    await writeOwnerOnlyFile(join(folder, SLASHING_FILE), held.slashingJson);
  }
  await writeOwnerOnlyFile(
    join(validator, KEYSTORE_FILE),
    JSON.stringify(keystore),
  );
}

/**
 * @param nowMs - The time writeHeldKeystore was given.
 * @returns The EIP-3076 file an imported, held key came with.
 */
export function readHeldSlashingFile(
  root: string,
  pubkey: string,
  nowMs: number,
): Promise<string> {
  const folder = join(root, "hold", `${folderName(pubkey)}-${nowMs}`);
  return readFile(join(folder, SLASHING_FILE), "utf8");
}

/** Writes the password Nimbus reads while it loads the key (S24). */
export async function writePasswordFile(
  root: string,
  pubkey: string,
  password: string,
): Promise<void> {
  const name = folderName(pubkey);
  const secrets = join(root, "nimbus", "secrets");
  await makeOwnerOnlyDirs([join(root, "nimbus"), secrets]);
  await writeOwnerOnlyFile(join(secrets, name), password);
}

/**
 * Removes the password file the app wrote for its key, and a half-written
 * one. Another key's password may be the only copy, so it stays.
 * @returns How many files were there.
 */
export async function removePasswordFiles(
  root: string,
  pubkey: string,
): Promise<number> {
  const prefix = folderName(pubkey);
  const secrets = join(root, "nimbus", "secrets");
  const names = (await listIfExists(secrets)).filter((name) =>
    name.startsWith(prefix),
  );
  for (const name of names) await rm(join(secrets, name), { force: true });
  return names.length;
}

let lastChange: Promise<unknown> = Promise.resolve();

/**
 * Runs one change of the key files and their record at a time, so the start
 * guard never sees a new key whose record is not written yet.
 */
export function inKeyFileOrder<T>(change: () => Promise<T>): Promise<T> {
  const result = lastChange.then(change);
  lastChange = result.catch(() => undefined);
  return result;
}
