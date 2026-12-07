import { mkdir, open, rm, stat, type FileHandle } from "node:fs/promises";
import { basename, join } from "node:path";
import { chromiumFetch, type FetchLike } from "./chromiumFetch";
import { sha256OfFile } from "./fileSha256";
import {
  NodeBinaryError,
  NodeBinaryErrorCode,
  verificationFailed,
} from "./nodeBinaryError";
import type { BinaryPin } from "./pins";

/** Abort when no bytes arrive for this long; the next attempt resumes. */
export const STALL_TIMEOUT_MS = 30_000;
export const MAX_ATTEMPTS = 3;
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const HTTP_OK = 200;
const HTTP_PARTIAL_CONTENT = 206;

export interface DownloadOptions {
  /** `<userData>/node/bin/.partial` */
  readonly partialDir: string;
  readonly fetchImpl?: FetchLike;
  readonly stallTimeoutMs?: number;
  readonly maxAttempts?: number;
}

async function sizeOf(file: string): Promise<number> {
  try {
    return (await stat(file)).size;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw err;
  }
}

/** One request: appends to the partial on 206, rewrites it on 200. */
async function fetchRest(
  pin: BinaryPin,
  file: string,
  fetchImpl: FetchLike,
  stallTimeoutMs: number,
): Promise<void> {
  const have = await sizeOf(file);
  if (have === pin.archiveBytes) return;
  const controller = new AbortController();
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () =>
      reject(new Error(`no data for ${stallTimeoutMs} ms`)),
    );
  });
  aborted.catch(() => {});
  let timer = setTimeout(() => controller.abort(), stallTimeoutMs);
  const headers: Record<string, string> =
    have > 0 ? { Range: `bytes=${have}-` } : {};
  let fileHandle: FileHandle | undefined;
  try {
    const response = await Promise.race([
      fetchImpl(pin.url, { headers, signal: controller.signal }),
      aborted,
    ]);
    const isResume = response.status === HTTP_PARTIAL_CONTENT && have > 0;
    if (!isResume && response.status !== HTTP_OK) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (!response.body) throw new Error("empty response");
    fileHandle = await open(file, isResume ? "a" : "w", FILE_MODE);
    let written = isResume ? have : 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      written += value.length;
      if (written > pin.archiveBytes) throw verificationFailed();
      await fileHandle.write(value);
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), stallTimeoutMs);
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
    await fileHandle?.close();
  }
}

/**
 * Downloads the pinned archive into `partialDir` with resume (doc 2.2), then
 * checks its sha256. A mismatch or an oversized file deletes it.
 * @returns The path of the verified archive.
 * @throws {NodeBinaryError} VERIFICATION_FAILED, or DOWNLOAD_FAILED after
 *   `maxAttempts` failed requests (the partial is kept for the next call).
 */
export async function downloadArchive(
  pin: BinaryPin,
  options: DownloadOptions,
): Promise<string> {
  const {
    partialDir,
    fetchImpl = chromiumFetch,
    stallTimeoutMs = STALL_TIMEOUT_MS,
    maxAttempts = MAX_ATTEMPTS,
  } = options;
  await mkdir(partialDir, { recursive: true, mode: DIR_MODE });
  const file = join(partialDir, basename(new URL(pin.url).pathname));
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      if ((await sizeOf(file)) > pin.archiveBytes) throw verificationFailed();
      await fetchRest(pin, file, fetchImpl, stallTimeoutMs);
      if ((await sha256OfFile(file)) !== pin.archiveSha256) {
        throw verificationFailed();
      }
      return file;
    } catch (err) {
      if (err instanceof NodeBinaryError) {
        if (err.code === NodeBinaryErrorCode.VERIFICATION_FAILED) {
          await rm(file, { force: true });
        }
        throw err;
      }
      lastError = err;
    }
  }
  throw new NodeBinaryError(
    NodeBinaryErrorCode.DOWNLOAD_FAILED,
    `${pin.client} ${pin.version} download failed after ${maxAttempts} attempts: ${(lastError as Error).message}`,
  );
}
