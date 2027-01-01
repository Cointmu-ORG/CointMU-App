import { readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  bytesStillMissing,
  downloadArchive,
  partialArchivePath,
  type DownloadListener,
} from "./archiveDownload";
import {
  installBinary,
  installDir,
  verifyInstalledBinary,
} from "./binaryInstall";
import type { FetchLike } from "./chromiumFetch";
import {
  FILE_NOT_FOUND_CODE,
  NodeBinaryError,
  NodeBinaryErrorCode,
} from "./nodeBinaryError";
import {
  getBinaryPin,
  NODE_CLIENTS,
  type NodeClient,
  type PlatformKey,
} from "./pins";

const PARTIAL_DIR = ".partial";
const REMOVE_OPTIONS = { recursive: true, force: true } as const;

/** @returns `<userData>/node/bin`, where node binaries are cached (doc 2.2). */
export function nodeBinRoot(userDataDir: string): string {
  return join(userDataDir, "node", "bin");
}

export interface EnsureDeps {
  readonly binRoot: string;
  /**
   * Shows the download size and asks (doc 2.2 step 1); true to download. The
   * size leaves out what a kept partial already holds.
   */
  readonly confirmDownload: (sizeBytes: number) => Promise<boolean>;
  readonly platformKey?: PlatformKey | null;
  readonly fetchImpl?: FetchLike;
  readonly retryDelayMs?: number;
  /** Not called when the binary is installed already. */
  readonly onProgress?: DownloadListener;
}

/** Runs in flight, by client, binRoot and platform. */
const inFlight = new Map<string, Promise<string>>();

function isMissingOrChanged(err: unknown): boolean {
  return (
    err instanceof NodeBinaryError &&
    (err.code === NodeBinaryErrorCode.NOT_INSTALLED ||
      err.code === NodeBinaryErrorCode.VERIFICATION_FAILED)
  );
}

async function ensure(client: NodeClient, deps: EnsureDeps): Promise<string> {
  const pin = getBinaryPin(client, deps.platformKey);
  try {
    return await verifyInstalledBinary(pin, deps.binRoot);
  } catch (err) {
    if (!isMissingOrChanged(err)) throw err;
  }
  const partialDir = join(deps.binRoot, PARTIAL_DIR);
  if (!(await deps.confirmDownload(await bytesStillMissing(pin, partialDir)))) {
    throw new NodeBinaryError(
      NodeBinaryErrorCode.DECLINED,
      `The ${client} ${pin.version} download was declined`,
    );
  }
  const archive = await downloadArchive(pin, {
    partialDir,
    fetchImpl: deps.fetchImpl,
    retryDelayMs: deps.retryDelayMs,
    onProgress: deps.onProgress,
  });
  return installBinary(pin, archive, deps.binRoot);
}

/**
 * Returns the pinned client binary, verified; when it is missing or changed,
 * asks, downloads and installs it first (doc 2.2). Concurrent calls for one
 * client, binRoot and platform share a single run.
 * @returns The binary's path.
 * @throws {NodeBinaryError} DECLINED, UNSUPPORTED_PLATFORM, DOWNLOAD_FAILED,
 *   VERIFICATION_FAILED or EXTRACT_FAILED.
 */
export function ensureNodeBinary(
  client: NodeClient,
  deps: EnsureDeps,
): Promise<string> {
  const key = JSON.stringify([client, deps.binRoot, deps.platformKey ?? null]);
  const running = inFlight.get(key);
  if (running) return running;
  const job = ensure(client, deps).finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}

/**
 * The check to run before every spawn of geth or Nimbus (doc 2.2 step 5).
 * @returns The binary's path.
 * @throws {NodeBinaryError} NOT_INSTALLED or VERIFICATION_FAILED.
 */
export function verifyNodeBinary(
  client: NodeClient,
  binRoot: string,
  platformKey?: PlatformKey | null,
): Promise<string> {
  return verifyInstalledBinary(getBinaryPin(client, platformKey), binRoot);
}

async function namesIn(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === FILE_NOT_FOUND_CODE) return [];
    throw err;
  }
}

/** @returns The archive name the client's pin downloads, or null if none. */
function pinnedArchiveName(
  client: NodeClient,
  platformKey: PlatformKey | null | undefined,
): string | null {
  try {
    return basename(partialArchivePath(getBinaryPin(client, platformKey), ""));
  } catch (err) {
    if (
      err instanceof NodeBinaryError &&
      err.code === NodeBinaryErrorCode.UNSUPPORTED_PLATFORM
    )
      return null;
    throw err;
  }
}

/**
 * Empties `.partial` but for the other clients' pinned archives, which may be
 * downloads to resume. The client's own archive is no longer needed once its
 * pinned version runs, and archives of versions no longer pinned never are.
 */
async function pruneArchives(
  client: NodeClient,
  binRoot: string,
  platformKey: PlatformKey | null | undefined,
): Promise<void> {
  const partialDir = join(binRoot, PARTIAL_DIR);
  const keep = new Set(
    NODE_CLIENTS.filter((other) => other !== client).map((other) =>
      pinnedArchiveName(other, platformKey),
    ),
  );
  for (const name of await namesIn(partialDir)) {
    if (!keep.has(name)) await rm(join(partialDir, name), REMOVE_OPTIONS);
  }
}

/**
 * Deletes the client's cached versions other than the pinned one, and the
 * downloaded archives no pin still needs. Call it only after the pinned
 * version has run successfully (doc 2.2 step 6).
 */
export async function pruneOldVersions(
  client: NodeClient,
  binRoot: string,
  platformKey?: PlatformKey | null,
): Promise<void> {
  const keep = basename(installDir(getBinaryPin(client, platformKey), binRoot));
  for (const name of await namesIn(binRoot)) {
    const isOther = name.startsWith(`${client}-`) && name !== keep;
    if (isOther && !name.startsWith(`${keep}.`)) {
      await rm(join(binRoot, name), REMOVE_OPTIONS);
    }
  }
  await pruneArchives(client, binRoot, platformKey);
}
