import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import type { NodeClient } from "../../nodeBinaries";

/** Built from native/node-supervisor; ships in resources/bin/win. */
export const SUPERVISOR_EXECUTABLE = "node-supervisor.exe";
const INTERRUPT_TIMEOUT_MS = 5_000;

const execFileAsync = promisify(execFile);

/** What to spawn for a node client, and whether node-supervisor.exe runs it. */
export interface NodeLaunchCommand {
  file: string;
  args: string[];
  isSupervised: boolean;
}

export interface NodeLaunchOptions {
  /** Selects the supervisor's readiness rule (native/node-supervisor). */
  child: NodeClient;
  binaryPath: string;
  childArgs: string[];
  platform: NodeJS.Platform;
  graceMs: number;
  /** How long the supervisor waits for a child still starting; see gethReadiness.ts. */
  readyWaitMs: number;
  /** node-supervisor.exe's path (resources/bin/win). */
  supervisor: string;
  hasFile?: (path: string) => boolean;
}

/**
 * On Windows a node client runs under node-supervisor.exe
 * (native/node-supervisor), which must be spawned detached with its stdin
 * piped (#97). libuv puts every non-detached child in a job that Windows
 * terminates with this process, so the client itself would die uncleanly with
 * it. The detached supervisor survives, and when its stdin closes (the client
 * stopped here, or this process gone) it interrupts the client once it can
 * take it (geth: up to readyWaitMs; Nimbus: at once), kills it after graceMs,
 * and exits with the client's code. The client's output reaches this process
 * through the supervisor. Elsewhere, or without the supervisor (a dev build
 * without Go), it is the client itself.
 * @param options - See NodeLaunchOptions.
 * @returns The command to spawn.
 */
export function nodeLaunchCommand(
  options: NodeLaunchOptions,
): NodeLaunchCommand {
  const { binaryPath, childArgs, platform, supervisor } = options;
  const hasFile = options.hasFile ?? existsSync;
  if (platform !== "win32" || !hasFile(supervisor)) {
    return { file: binaryPath, args: childArgs, isSupervised: false };
  }
  return {
    file: supervisor,
    args: [
      "run",
      "--grace-ms",
      String(options.graceMs),
      "--ready-wait-ms",
      String(options.readyWaitMs),
      "--child",
      options.child,
      "--",
      binaryPath,
      ...childArgs,
    ],
    isSupervised: true,
  };
}

/**
 * Asks a client on Windows that runs without a supervisor (a geth left by an
 * older version) to shut down cleanly: `node-supervisor.exe interrupt --child
 * <client> <pid>` raises CTRL_BREAK (geth) or CTRL_C (Nimbus) on its console.
 * @param pid - The client process.
 * @param supervisor - The node-supervisor.exe path.
 * @param client - Picks the console event.
 * @returns True once the interrupt is sent; false when it was not (supervisor
 *   missing, refused or failed) and the client has to be killed instead.
 */
export async function interruptOnWindows(
  pid: number,
  supervisor: string,
  client: NodeClient,
): Promise<boolean> {
  try {
    await execFileAsync(
      supervisor,
      ["interrupt", "--child", client, String(pid)],
      { timeout: INTERRUPT_TIMEOUT_MS, windowsHide: true },
    );
    return true;
  } catch (err) {
    console.warn(
      `[node:stop] Could not interrupt ${pid}; killing it instead:`,
      err,
    );
    return false;
  }
}
