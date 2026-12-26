import { mkdir, open, rm, stat, type FileHandle } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromiumFetch, type FetchLike } from "./chromiumFetch";
import { sha256OfFile } from "./fileSha256";
import {
  FILE_NOT_FOUND_CODE,
  NodeBinaryError,
  NodeBinaryErrorCode,
  verificationFailed,
} from "./nodeBinaryError";
import type { BinaryPin } from "./pins";

/** Abort when no bytes arrive for this long; the next attempt resumes. */
export const STALL_TIMEOUT_MS = 30_000;
export const MAX_ATTEMPTS = 3;
/** Wait before the first retry; it doubles before each later one. */
export const RETRY_DELAY_MS = 1_000;
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const HTTP_OK = 200;
const HTTP_PARTIAL_CONTENT = 206;
const CONTENT_RANGE_START = /^bytes (\d+)-/;

/**
 * Hears the bytes on disk when a body starts (a resume keeps some, a restart
 * has 0) and after each chunk. It must not throw.
 */
export type DownloadListener = (
  receivedBytes: number,
  totalBytes: number,
) => void;

export interface DownloadOptions {
  /** `<userData>/node/bin/.partial` */
  readonly partialDir: string;
  readonly fetchImpl?: FetchLike;
  readonly stallTimeoutMs?: number;
  readonly maxAttempts?: number;
  readonly retryDelayMs?: number;
  readonly onProgress?: DownloadListener;
}

async function sizeOf(file: string): Promise<number> {
  try {
    return (await stat(file)).size;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === FILE_NOT_FOUND_CODE) return 0;
    throw err;
  }
}

/** @returns Where the pinned archive is downloaded to and kept. */
export function partialArchivePath(pin: BinaryPin, partialDir: string): string {
  return join(partialDir, basename(new URL(pin.url).pathname));
}

/**
 * @returns The bytes a download of the pinned archive still needs: all of
 *   them when the kept partial is larger than the pin (it gets deleted).
 */
export async function bytesStillMissing(
  pin: BinaryPin,
  partialDir: string,
): Promise<number> {
  const have = await sizeOf(partialArchivePath(pin, partialDir));
  return have > pin.archiveBytes ? pin.archiveBytes : pin.archiveBytes - have;
}

// maxAttempts 0 leaves no error to report.
const reasonOf = (err: unknown): string =>
  err instanceof Error ? err.message : String(err ?? "no attempt made");

/** A 206 must continue at the byte asked for (RFC 9110 14.4). */
function startsAt(response: Response, offset: number): boolean {
  const range = CONTENT_RANGE_START.exec(
    response.headers.get("Content-Range") ?? "",
  );
  return range !== null && Number(range[1]) === offset;
}

/** One request: appends to the partial on 206, rewrites it on 200. */
async function fetchRest(
  pin: BinaryPin,
  file: string,
  options: {
    readonly fetchImpl: FetchLike;
    readonly stallTimeoutMs: number;
    readonly onProgress?: DownloadListener;
  },
): Promise<void> {
  const { fetchImpl, stallTimeoutMs, onProgress } = options;
  const have = await sizeOf(file);
  if (have === pin.archiveBytes) return;
  const controller = new AbortController();
  const stalled = new Error(`no data for ${stallTimeoutMs} ms`);
  let timer = setTimeout(() => controller.abort(stalled), stallTimeoutMs);
  const headers: Record<string, string> =
    have > 0 ? { Range: `bytes=${have}-` } : {};
  try {
    const response = await untilAborted(
      fetchImpl(pin.url, { headers, signal: controller.signal }),
      controller.signal,
    );
    const isResume = response.status === HTTP_PARTIAL_CONTENT && have > 0;
    if (!isResume && response.status !== HTTP_OK) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (isResume && !startsAt(response, have)) {
      // Appending another range would only fail the sha256 at the end.
      await rm(file, { force: true });
      throw new Error(`206 did not continue at byte ${have}; restarting`);
    }
    if (!response.body) throw new Error("empty response");
    const startBytes = isResume ? have : 0;
    onProgress?.(startBytes, pin.archiveBytes);
    await writeBody(response.body, {
      file,
      startBytes,
      limitBytes: pin.archiveBytes,
      signal: controller.signal,
      onChunk: (written) => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(stalled), stallTimeoutMs);
        onProgress?.(written, pin.archiveBytes);
      },
    });
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/** Rejects with the abort reason even when the transport ignores the signal. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
    promise.then(resolve, reject);
  });
}

interface BodyTarget {
  readonly file: string;
  /** Bytes already in the file: append after them, or 0 to rewrite it. */
  readonly startBytes: number;
  readonly limitBytes: number;
  /** Aborted on a stall. */
  readonly signal: AbortSignal;
  /** Hears the bytes in the file after each chunk. */
  readonly onChunk: (writtenBytes: number) => void;
}

/**
 * Streams the body into the file. A stall cancels the reader, so the pending
 * read ends; racing every read against the stall instead would keep each
 * chunk reachable until the download ends.
 */
async function writeBody(
  body: ReadableStream<Uint8Array>,
  target: BodyTarget,
): Promise<void> {
  const reader = body.getReader();
  // A failed cancel needs no report: the read below fails with the cause.
  const cancel = (): void => {
    reader.cancel(target.signal.reason).catch(() => undefined);
  };
  target.signal.addEventListener("abort", cancel, { once: true });
  const flags = target.startBytes > 0 ? "a" : "w";
  const fileHandle: FileHandle = await open(target.file, flags, FILE_MODE);
  try {
    let written = target.startBytes;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      written += value.length;
      if (written > target.limitBytes) throw verificationFailed();
      await fileHandle.write(value);
      target.onChunk(written);
    }
    if (target.signal.aborted) throw target.signal.reason;
  } finally {
    target.signal.removeEventListener("abort", cancel);
    await fileHandle.close();
  }
}

/**
 * Downloads the pinned archive into `partialDir` with resume (doc 2.2), then
 * checks its sha256. A mismatch or an oversized file deletes it; a file that
 * is still short is kept and resumed.
 * @returns The path of the verified archive.
 * @throws {NodeBinaryError} VERIFICATION_FAILED, or DOWNLOAD_FAILED after
 *   `maxAttempts` failed requests (the partial is kept for the next call).
 *   Retries wait `retryDelayMs`, doubled each time.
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
    retryDelayMs = RETRY_DELAY_MS,
  } = options;
  await mkdir(partialDir, { recursive: true, mode: DIR_MODE });
  const file = partialArchivePath(pin, partialDir);
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (attempt > 0) await sleep(retryDelayMs * 2 ** (attempt - 1));
    try {
      if ((await sizeOf(file)) > pin.archiveBytes) throw verificationFailed();
      await fetchRest(pin, file, {
        fetchImpl,
        stallTimeoutMs,
        onProgress: options.onProgress,
      });
      const have = await sizeOf(file);
      // Short means unfinished, not tampered: keep it and resume.
      if (have < pin.archiveBytes) {
        throw new Error(`ended early at ${have} of ${pin.archiveBytes} bytes`);
      }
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
    `${pin.client} ${pin.version} download failed after ${maxAttempts} attempts: ${reasonOf(lastError)}`,
  );
}
