import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NodeClient } from "../../nodeBinaries";

/**
 * The PID files of the node clients this app spawned (doc 2.3): geth.pid and
 * nimbus.pid in the node root, and the 1.x geth.pid in the 1.x data root. On
 * Windows the PID is node-supervisor.exe's.
 */

/** The 1.x geth PID file name; chain data copies skip it. */
export const PID_FILE_NAME = "geth.pid";

/**
 * @param client - geth or nimbus.
 * @param root - The folder that holds the client's data directory.
 * @returns Where the PID of the running client is recorded.
 */
export function pidFilePath(client: NodeClient, root: string): string {
  return join(root, `${client}.pid`);
}

/**
 * Records the PID of a freshly spawned client so the next app start can find
 * it if this process dies without stopping it (SIGKILL, crash, power loss).
 * @param client - geth or nimbus.
 * @param root - The folder that holds the client's data directory.
 * @param pid - The spawned process's PID.
 */
export function writeNodePidFile(
  client: NodeClient,
  root: string,
  pid: number,
): void {
  try {
    writeFileSync(pidFilePath(client, root), String(pid));
  } catch (err) {
    console.warn(`[node:orphan] Could not record the ${client} PID:`, err);
  }
}

/**
 * Forgets a client that has exited. Leaves the file alone when it already
 * names a newer process, so a late exit event cannot erase the next spawn's
 * record.
 * @param client - geth or nimbus.
 * @param root - The folder that holds the client's data directory.
 * @param pid - The PID of the process that exited.
 */
export function removeNodePidFile(
  client: NodeClient,
  root: string,
  pid: number,
): void {
  const file = pidFilePath(client, root);
  try {
    if (readFileSync(file, "utf8").trim() === String(pid)) {
      rmSync(file, { force: true });
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      console.warn(
        `[node:orphan] Could not clear the ${client} PID file:`,
        err,
      );
    }
  }
}

/**
 * @param text - The PID file content.
 * @returns The PID, or null when the content is not a positive integer.
 */
export function parsePidFile(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const pid = Number(trimmed);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}
