import {
  NodeBinaryError,
  NodeBinaryErrorCode,
  type NodeClient,
} from "../nodeBinaries";

const CLIENTS: readonly NodeClient[] = ["geth", "nimbus"];
const BYTES_PER_MB = 1_000_000;

export interface MissingDownloadDeps {
  /** verifyNodeBinary for the current platform. */
  readonly verify: (client: NodeClient) => Promise<string>;
  /** The pinned archive size of the client. */
  readonly archiveBytes: (client: NodeClient) => number;
}

const isMissing = (err: unknown): boolean =>
  err instanceof NodeBinaryError &&
  (err.code === NodeBinaryErrorCode.NOT_INSTALLED ||
    err.code === NodeBinaryErrorCode.VERIFICATION_FAILED);

/**
 * The bytes the switch to full mode downloads (doc 2.2 step 1). A kept
 * partial download is not subtracted, so the size shown is an upper bound.
 * @param deps - The binary check and the pinned sizes.
 * @returns 0 when both clients are installed and verified.
 * @throws What the check threw for any reason but missing or changed.
 */
export async function missingDownloadBytes(
  deps: MissingDownloadDeps,
): Promise<number> {
  let total = 0;
  for (const client of CLIENTS) {
    try {
      await deps.verify(client);
    } catch (err) {
      if (!isMissing(err)) throw err;
      total += deps.archiveBytes(client);
    }
  }
  return total;
}

/** @returns The size in whole megabytes, rounded up, as the dialog shows it. */
export function formatDownloadSize(bytes: number): string {
  return `${Math.ceil(bytes / BYTES_PER_MB)} MB`;
}
