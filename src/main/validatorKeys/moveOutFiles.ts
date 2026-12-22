/**
 * The two files a moved-out key leaves with (phase 14 L12): its keystore,
 * encrypted again with the user's password, and its EIP-3076 history.
 */
import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readFolderKeystore, readFolderSlashingFile } from "./keyFiles";
import type { ValidatorKeyRecord } from "./keyRecord";
import { createVerifiedKeystore, decryptKeystore } from "./keystore";
import type { KeyVault } from "./keyVault";
import { loadPassword } from "./passwordStore";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

const OWNER_ONLY_FILE = 0o600;
/** `0x` and the first 8 hex digits name the files. */
const SHORT_PUBKEY_LENGTH = 10;
const ERROR_NOT_FOUND = "ENOENT";

export function moveOutFileNames(pubkey: string): {
  readonly keystore: string;
  readonly slashing: string;
} {
  const short = pubkey.slice(0, SHORT_PUBKEY_LENGTH);
  return {
    keystore: `keystore-${short}.json`,
    slashing: `slashing_protection-${short}.json`,
  };
}

async function assertMissing(path: string): Promise<void> {
  try {
    await access(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === ERROR_NOT_FOUND) return;
    throw err;
  }
  throw new ValidatorKeyError(
    ValidatorKeyErrorCode.FILE_EXISTS,
    "The folder already has a file of that name",
  );
}

function pathOf(keystore: unknown): string {
  const { path } = keystore as { path?: unknown };
  return typeof path === "string" ? path : "";
}

async function reencrypt(
  vault: KeyVault,
  record: ValidatorKeyRecord,
  keystore: unknown,
  password: string,
): Promise<string> {
  const ownPassword = await loadPassword(vault.passwords, record);
  const secret = await decryptKeystore(keystore, ownPassword);
  try {
    const path = pathOf(keystore);
    return JSON.stringify(
      await createVerifiedKeystore({ secret, password, path }),
    );
  } finally {
    secret.fill(0);
  }
}

/**
 * Writes the key's two files into the picked folder, never over a file.
 * @param held - The hold folder of the moved-out key.
 * @param target - The folder the user picked.
 * @throws ValidatorKeyError FILE_EXISTS before anything is written; the
 *   hold folder keeps both, so a retry can pick another folder.
 */
export async function writeMoveOutFiles(
  vault: KeyVault,
  record: ValidatorKeyRecord,
  folders: { readonly held: string; readonly target: string },
  password: string,
): Promise<void> {
  const names = moveOutFileNames(record.pubkey);
  const keystorePath = join(folders.target, names.keystore);
  const slashingPath = join(folders.target, names.slashing);
  await assertMissing(keystorePath);
  await assertMissing(slashingPath);
  const slashing = await readFolderSlashingFile(folders.held);
  if (slashing === null) {
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.EXPORT_FAILED,
      "The held key has no slashing protection file",
    );
  }
  const keystore = await reencrypt(
    vault,
    record,
    await readFolderKeystore(folders.held),
    password,
  );
  const options = { flag: "wx", mode: OWNER_ONLY_FILE } as const;
  await writeFile(slashingPath, slashing, options);
  await writeFile(keystorePath, keystore, options);
}
