import { readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { downloadArchive } from "./archiveDownload";
import {
  installBinary,
  installDir,
  verifyInstalledBinary,
} from "./binaryInstall";
import type { FetchLike } from "./chromiumFetch";
import { NodeBinaryError, NodeBinaryErrorCode } from "./nodeBinaryError";
import { getBinaryPin, type NodeClient, type PlatformKey } from "./pins";

const PARTIAL_DIR = ".partial";

/** @returns `<userData>/node/bin`, where node binaries are cached (doc 2.2). */
export function nodeBinRoot(userDataDir: string): string {
  return join(userDataDir, "node", "bin");
}

export interface EnsureDeps {
  readonly binRoot: string;
  /** Shows the download size and asks (doc 2.2 step 1); true to download. */
  readonly confirmDownload: (sizeBytes: number) => Promise<boolean>;
  readonly platformKey?: PlatformKey | null;
  readonly fetchImpl?: FetchLike;
}

const inFlight = new Map<NodeClient, Promise<string>>();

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
  if (!(await deps.confirmDownload(pin.archiveBytes))) {
    throw new NodeBinaryError(
      NodeBinaryErrorCode.DECLINED,
      `The ${client} ${pin.version} download was declined`,
    );
  }
  const archive = await downloadArchive(pin, {
    partialDir: join(deps.binRoot, PARTIAL_DIR),
    fetchImpl: deps.fetchImpl,
  });
  return installBinary(pin, archive, deps.binRoot);
}

/**
 * Returns the pinned client binary, verified; when it is missing or changed,
 * asks, downloads and installs it first (doc 2.2). Concurrent calls for one
 * client share a single run.
 * @returns The binary's path.
 * @throws {NodeBinaryError} DECLINED, UNSUPPORTED_PLATFORM, DOWNLOAD_FAILED,
 *   VERIFICATION_FAILED or EXTRACT_FAILED.
 */
export function ensureNodeBinary(
  client: NodeClient,
  deps: EnsureDeps,
): Promise<string> {
  const running = inFlight.get(client);
  if (running) return running;
  const job = ensure(client, deps).finally(() => inFlight.delete(client));
  inFlight.set(client, job);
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

/**
 * Deletes the client's cached versions other than the pinned one. Call it only
 * after the pinned version has run successfully (doc 2.2 step 6).
 */
export async function pruneOldVersions(
  client: NodeClient,
  binRoot: string,
  platformKey?: PlatformKey | null,
): Promise<void> {
  const keep = basename(installDir(getBinaryPin(client, platformKey), binRoot));
  let names: string[];
  try {
    names = await readdir(binRoot);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
  for (const name of names) {
    const isOther = name.startsWith(`${client}-`) && name !== keep;
    if (isOther && !name.startsWith(`${keep}.`)) {
      await rm(join(binRoot, name), { recursive: true, force: true });
    }
  }
}
