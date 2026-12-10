import { randomBytes } from "node:crypto";
import { chmod, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, posix } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { extractMember } from "./archiveExtract";
import { sha256OfFile } from "./fileSha256";
import {
  FILE_NOT_FOUND_CODE,
  NodeBinaryError,
  NodeBinaryErrorCode,
  verificationFailed,
} from "./nodeBinaryError";
import type { BinaryPin } from "./pins";

const DIR_MODE = 0o700;
const EXEC_MODE = 0o755;
// `<client>-<version>.tmp-<hex>` is never an install; a killed run leaves it.
const TMP_MARK = ".tmp-";
const TMP_SUFFIX_BYTES = 4;
const WORK_SUFFIX = ".x";
// Windows scanners briefly lock a new .exe (EPERM/EBUSY/EACCES on rename or
// delete); retry like graceful-fs does.
const LOCK_CODES: ReadonlySet<string> = new Set(["EPERM", "EBUSY", "EACCES"]);
const LOCK_ATTEMPTS = 5;
const LOCK_RETRY_DELAY_MS = 100;
const REMOVE_OPTIONS = {
  recursive: true,
  force: true,
  maxRetries: LOCK_ATTEMPTS,
  retryDelay: LOCK_RETRY_DELAY_MS,
} as const;

/** @returns `<binRoot>/<client>-<version>`, the version's install folder. */
export function installDir(pin: BinaryPin, binRoot: string): string {
  return join(binRoot, `${pin.client}-${pin.version}`);
}

function binaryFile(pin: BinaryPin, binRoot: string): string {
  return join(installDir(pin, binRoot), posix.basename(pin.binaryPath));
}

function isLocked(err: unknown): boolean {
  return LOCK_CODES.has((err as NodeJS.ErrnoException).code ?? "");
}

async function renameWhenUnlocked(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (err) {
      if (attempt >= LOCK_ATTEMPTS || !isLocked(err)) throw err;
      await sleep(LOCK_RETRY_DELAY_MS * attempt);
    }
  }
}

/** Cleanup only: a failure is logged, so it never hides the install's own error. */
async function removeLeftover(path: string): Promise<void> {
  try {
    await rm(path, REMOVE_OPTIONS);
  } catch (err) {
    console.warn(
      "[node-binaries] Could not remove",
      path,
      (err as Error).message,
    );
  }
}

async function removeStaleTmp(pin: BinaryPin, binRoot: string): Promise<void> {
  const prefix = `${pin.client}-${pin.version}${TMP_MARK}`;
  for (const name of await readdir(binRoot)) {
    if (name.startsWith(prefix)) await removeLeftover(join(binRoot, name));
  }
}

/**
 * Extracts the pinned binary from a verified archive, checks its sha256,
 * makes it executable and moves it into installDir in one rename (doc 2.2
 * step 4). Deletes the archive after success.
 * @returns The installed binary's path.
 * @throws {NodeBinaryError} EXTRACT_FAILED or VERIFICATION_FAILED; nothing
 *   is left installed then.
 */
export async function installBinary(
  pin: BinaryPin,
  archivePath: string,
  binRoot: string,
): Promise<string> {
  await mkdir(binRoot, { recursive: true, mode: DIR_MODE });
  await removeStaleTmp(pin, binRoot);
  const stage = `${installDir(pin, binRoot)}${TMP_MARK}${randomBytes(TMP_SUFFIX_BYTES).toString("hex")}`;
  const work = `${stage}${WORK_SUFFIX}`;
  try {
    await mkdir(stage, { mode: DIR_MODE });
    await mkdir(work, { mode: DIR_MODE });
    const extracted = await extractMember(archivePath, pin.binaryPath, work);
    if ((await sha256OfFile(extracted)) !== pin.binarySha256) {
      throw verificationFailed();
    }
    const staged = join(stage, posix.basename(pin.binaryPath));
    await renameWhenUnlocked(extracted, staged);
    await chmod(staged, EXEC_MODE);
    await rm(installDir(pin, binRoot), REMOVE_OPTIONS);
    await renameWhenUnlocked(stage, installDir(pin, binRoot));
  } finally {
    await removeLeftover(work);
    await removeLeftover(stage);
  }
  await removeLeftover(archivePath);
  return binaryFile(pin, binRoot);
}

/**
 * The pre-spawn check (doc 2.2 step 5): call it before every spawn. A binary
 * that no longer matches its pin is removed, so the next ensure downloads it
 * again.
 * @returns The installed binary's path.
 * @throws {NodeBinaryError} NOT_INSTALLED, or VERIFICATION_FAILED.
 */
export async function verifyInstalledBinary(
  pin: BinaryPin,
  binRoot: string,
): Promise<string> {
  const file = binaryFile(pin, binRoot);
  let actual: string;
  try {
    actual = await sha256OfFile(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== FILE_NOT_FOUND_CODE) throw err;
    throw new NodeBinaryError(
      NodeBinaryErrorCode.NOT_INSTALLED,
      `${pin.client} ${pin.version} is not installed`,
    );
  }
  if (actual !== pin.binarySha256) {
    await rm(installDir(pin, binRoot), REMOVE_OPTIONS);
    throw verificationFailed();
  }
  return file;
}
