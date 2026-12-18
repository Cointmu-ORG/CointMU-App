/** Reading the files a key import takes, picked in main's own dialog. */
import { readFile, stat } from "node:fs/promises";
import { PUBKEY_PATTERN } from "./keyRecord";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

/** A keystore has 1 KB; an EIP-3076 file of a long-lived key has a few MiB. */
const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

/**
 * @param path - A path from main's file dialog, never from the renderer.
 * @throws ValidatorKeyError INVALID_INPUT for a file over the cap.
 */
export async function readImportFile(path: string): Promise<string> {
  const { size } = await stat(path);
  if (size > MAX_IMPORT_FILE_BYTES) {
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.INVALID_INPUT,
      "The picked file is too large",
    );
  }
  return readFile(path, "utf8");
}

/**
 * @param keystoreJson - The picked file's text.
 * @returns The public key it names, to show which key was picked.
 * @throws ValidatorKeyError INVALID_INPUT when it names none.
 */
export function readKeystorePubkey(keystoreJson: string): string {
  let pubkey: unknown;
  try {
    ({ pubkey } = JSON.parse(keystoreJson) as { pubkey?: unknown });
  } catch {
    pubkey = undefined;
  }
  const normal =
    typeof pubkey === "string"
      ? `0x${pubkey.toLowerCase().replace(/^0x/, "")}`
      : "";
  if (PUBKEY_PATTERN.test(normal)) return normal;
  throw new ValidatorKeyError(
    ValidatorKeyErrorCode.INVALID_INPUT,
    "Not an EIP-2335 keystore",
  );
}
