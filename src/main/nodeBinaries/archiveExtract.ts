import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { NodeBinaryError, NodeBinaryErrorCode } from "./nodeBinaryError";

const run = promisify(execFile);
const TAR_TIMEOUT_MS = 120_000;
const MAX_STDERR_CHARS = 300;
// Absolute paths, so PATH is never searched for tar.
const UNIX_TAR_PATHS = ["/usr/bin/tar", "/bin/tar"];
const WINDOWS_DIR_FALLBACK = "C:\\Windows";

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The OS tar: bsdtar on Windows 10+ and macOS (reads .zip and .tar.gz), GNU
 * tar on Linux (.tar.gz).
 */
async function findTar(): Promise<string> {
  if (process.platform === "win32") {
    const windowsDir = process.env.SystemRoot ?? WINDOWS_DIR_FALLBACK;
    return join(windowsDir, "System32", "tar.exe");
  }
  for (const path of UNIX_TAR_PATHS) {
    if (await isExecutable(path)) return path;
  }
  throw new NodeBinaryError(
    NodeBinaryErrorCode.EXTRACT_FAILED,
    `No tar found at ${UNIX_TAR_PATHS.join(" or ")}`,
  );
}

/**
 * Extracts one member of a verified archive with the OS tar, never through a
 * shell.
 * @param member - Its path inside the archive, `/` separated.
 * @returns The extracted file's path under `destDir`.
 * @throws {NodeBinaryError} EXTRACT_FAILED when tar fails or lacks the member.
 */
export async function extractMember(
  archivePath: string,
  member: string,
  destDir: string,
): Promise<string> {
  const tar = await findTar();
  try {
    await run(tar, ["-xf", archivePath, "-C", destDir, member], {
      timeout: TAR_TIMEOUT_MS,
    });
  } catch (err) {
    const { stderr, message } = err as { stderr?: string; message: string };
    const detail = (stderr || message).trim().slice(0, MAX_STDERR_CHARS);
    throw new NodeBinaryError(
      NodeBinaryErrorCode.EXTRACT_FAILED,
      `tar could not extract ${member}: ${detail}`,
    );
  }
  return join(destDir, ...member.split("/"));
}
