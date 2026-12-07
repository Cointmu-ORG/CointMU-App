import { randomBytes } from "node:crypto";
import { chmod, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, posix } from "node:path";
import { extractMember } from "./archiveExtract";
import { sha256OfFile } from "./fileSha256";
import {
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

/** @returns `<binRoot>/<client>-<version>`, the version's install folder. */
export function installDir(pin: BinaryPin, binRoot: string): string {
  return join(binRoot, `${pin.client}-${pin.version}`);
}

function binaryFile(pin: BinaryPin, binRoot: string): string {
  return join(installDir(pin, binRoot), posix.basename(pin.binaryPath));
}

async function removeStaleTmp(pin: BinaryPin, binRoot: string): Promise<void> {
  const prefix = `${pin.client}-${pin.version}${TMP_MARK}`;
  for (const name of await readdir(binRoot)) {
    if (name.startsWith(prefix)) {
      await rm(join(binRoot, name), { recursive: true, force: true });
    }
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
    await rename(extracted, staged);
    await chmod(staged, EXEC_MODE);
    await rm(installDir(pin, binRoot), { recursive: true, force: true });
    await rename(stage, installDir(pin, binRoot));
  } finally {
    await rm(work, { recursive: true, force: true });
    await rm(stage, { recursive: true, force: true });
  }
  await rm(archivePath, { force: true });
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
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    throw new NodeBinaryError(
      NodeBinaryErrorCode.NOT_INSTALLED,
      `${pin.client} ${pin.version} is not installed`,
    );
  }
  if (actual !== pin.binarySha256) {
    await rm(installDir(pin, binRoot), { recursive: true, force: true });
    throw verificationFailed();
  }
  return file;
}
