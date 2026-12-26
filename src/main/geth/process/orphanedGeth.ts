import { execFile } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import type { NodeClient } from "../../nodeBinaries";
import { interruptOnWindows } from "./nodeSupervisor";
import { GETH_READY_MARGIN_MS, GETH_READY_WAIT_MS } from "./gethReadiness";
import { awaitOrphanInterruptible, orphanIpcPath } from "./orphanReadiness";
import { reportInterruptibleWait } from "./gethStopWait";
import { parsePidFile, pidFilePath } from "./nodePidFile";

/** How long geth gets to close its database after SIGINT before SIGKILL. */
export const GETH_GRACEFUL_TIMEOUT_MS = 15_000;
/**
 * Nimbus's grace period (doc 2.3, Task A12): its clean stops took at most
 * 0.31 s on Linux (devnet) and 0.46 s on Windows (CI); twice that, rounded up
 * to 5 s, is below the 15 s floor, so the floor holds.
 */
export const NIMBUS_GRACEFUL_TIMEOUT_MS = 15_000;
/**
 * node-supervisor.exe kills its child itself after the grace period; killing
 * the supervisor (which takes the child with it) waits this much longer, so
 * its own kill comes first.
 */
export const SUPERVISOR_EXIT_MARGIN_MS = 5_000;
// node-supervisor.exe since 2.0; a 1.x geth may still run under the 1.x name.
const SUPERVISOR_EXECUTABLES = new Set([
  "node-supervisor.exe",
  "geth-supervisor.exe",
]);
const KILL_SETTLE_TIMEOUT_MS = 5_000;
const EXIT_POLL_INTERVAL_MS = 250;
const COMMAND_LINE_TIMEOUT_MS = 10_000;

/**
 * How each client's command line proves it is ours: its executable name (a
 * path segment, searched only before the data directory flag, so installs
 * under folders with spaces still match) and the flag naming its data
 * directory. The binary path is not compared: it lives in the userData cache
 * since 2.0, and a 1.x AppImage mounted at a new path on every launch.
 */
const MATCHERS: Readonly<
  Record<NodeClient, { executable: RegExp; dataDirFlags: readonly string[] }>
> = {
  geth: {
    executable: /(?:^|[\\/])geth(?:\.exe)?(?:\s|$)/i,
    dataDirFlags: [" --datadir "],
  },
  nimbus: {
    executable: /(?:^|[\\/])nimbus_beacon_node(?:\.exe)?(?:\s|$)/i,
    dataDirFlags: [" --data-dir=", " --data-dir "],
  },
};

const execFileAsync = promisify(execFile);

/** A client whose leftover process the next start must stop. */
export interface OrphanTarget {
  readonly client: NodeClient;
  /** Holds the PID file; the client's data directory lies inside it. */
  readonly root: string;
  /** Time between the interrupt and the kill. */
  readonly gracefulTimeoutMs: number;
  /**
   * node-supervisor.exe, which stops an unsupervised child cleanly on
   * Windows; without it such a child is killed there at once.
   */
  readonly supervisor?: string;
}

/**
 * Decides whether a process command line is a client this app started: the
 * executable is named after the client and its data directory lies inside
 * our root.
 * @param commandLine - The command line, with NUL (Linux) or space separators.
 * @param client - geth or nimbus.
 * @param root - The folder holding the client's data directory.
 * @param platform - Selects path separator and case rules.
 * @returns True only for our own client.
 */
export function isOwnNodeCommandLine(
  commandLine: string,
  client: NodeClient,
  root: string,
  platform: NodeJS.Platform,
): boolean {
  const isWindows = platform === "win32";
  const normalize = (text: string): string => {
    const plain = text.replace(/\0/g, " ").replace(/"/g, "").trim();
    return isWindows ? plain.toLowerCase() : plain;
  };
  const separator = isWindows ? "\\" : "/";
  const inRoot = `${normalize(root).replace(/[\\/]+$/, "")}${separator}`;
  const line = normalize(commandLine);
  const { executable, dataDirFlags } = MATCHERS[client];
  return dataDirFlags.some((flag) => {
    const at = line.indexOf(`${flag}${inRoot}`);
    return at >= 0 && executable.test(line.slice(0, at));
  });
}

/**
 * @param commandLine - A Windows command line, as Win32_Process reports it.
 * @returns True when its executable (the first, possibly quoted, token) is
 *   node-supervisor.exe or the 1.x geth-supervisor.exe, not when the name
 *   only appears in an argument.
 */
export function isSupervisorCommandLine(commandLine: string): boolean {
  const line = commandLine.trim();
  const executable = line.startsWith('"')
    ? line.slice(1, line.indexOf('"', 1))
    : line.split(/\s/, 1)[0];
  const name = executable.split(/[\\/]/).pop() ?? "";
  return SUPERVISOR_EXECUTABLES.has(name.toLowerCase());
}

/**
 * How to stop an orphan, by what the PID file names (both pass
 * isOwnNodeCommandLine: the supervisor's command line holds the child's).
 * - signal: outside Windows, SIGINT.
 * - await-supervisor: the supervisor. Its stdin closed when the app that
 *   started it went away, so it is already stopping its child; wait for it,
 *   also while it waits for a geth still starting (gethReadiness.ts).
 * - interrupt: a child without a supervisor (a geth written by an older
 *   version): `node-supervisor.exe interrupt`.
 */
export type OrphanStopMethod = "signal" | "await-supervisor" | "interrupt";

/**
 * @param commandLine - The orphan's command line.
 * @param platform - Selects the method.
 * @returns How to stop it.
 */
export function orphanStopMethod(
  commandLine: string,
  platform: NodeJS.Platform,
): OrphanStopMethod {
  if (platform !== "win32") return "signal";
  return isSupervisorCommandLine(commandLine)
    ? "await-supervisor"
    : "interrupt";
}

/**
 * @param pid - A process ID.
 * @returns The process command line, or null when the process is gone or the
 *   system names none for it.
 * @throws When the query fails while the process still exists.
 */
async function readCommandLine(pid: number): Promise<string | null> {
  try {
    if (process.platform === "linux") {
      return await readFile(`/proc/${pid}/cmdline`, "utf8");
    }
    const [command, args] =
      process.platform === "win32"
        ? [
            "powershell.exe",
            [
              "-NoProfile",
              "-NonInteractive",
              "-Command",
              // Stop: a failed query exits 1 instead of printing nothing.
              `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction Stop).CommandLine`,
            ],
          ]
        : // -ww: never truncate the command line to a column width.
          ["ps", ["-ww", "-o", "command=", "-p", String(pid)]];
    const { stdout } = await execFileAsync(command, args, {
      timeout: COMMAND_LINE_TIMEOUT_MS,
      windowsHide: true,
    });
    return stdout.trim() || null;
  } catch (err) {
    // A slow or failed query says nothing about a live process, which may be
    // a Nimbus holding the validator key: never take it for gone.
    if (isAlive(pid)) {
      throw new Error(`Could not read the command line of process ${pid}`, {
        cause: err,
      });
    }
    // ps exits 1 and /proc has no entry when the process is gone.
    return null;
  }
}

/**
 * @param pid - A process ID.
 * @returns True while the process exists.
 */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Sends a signal, treating a process that already exited as done. On Windows
 * every signal terminates the process outright.
 * @param pid - A process ID.
 * @param signal - The signal to send.
 */
function signalProcess(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ESRCH") throw err;
  }
}

/**
 * @param pid - A process ID.
 * @param timeoutMs - How long to wait.
 * @returns True when the process exited within the timeout.
 */
async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (isAlive(pid)) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, EXIT_POLL_INTERVAL_MS));
  }
  return true;
}

/**
 * @param pid - Our orphaned client or its supervisor.
 * @param commandLine - Its command line; a geth's names its IPC endpoint.
 * @param method - See orphanStopMethod.
 * @param supervisor - node-supervisor.exe, for the interrupt method.
 * @returns False when the orphan could not be stopped cleanly and must be
 *   killed.
 */
async function beginOrphanStop(
  pid: number,
  commandLine: string,
  method: OrphanStopMethod,
  target: OrphanTarget,
): Promise<boolean> {
  const { supervisor, client } = target;
  if (method === "signal") {
    // A geth's watcher may have died with the app: SIGINT only once it is
    // ready. Nimbus has no --ipcpath and takes SIGINT at once.
    const ipcPath = orphanIpcPath(commandLine, process.platform);
    if (ipcPath !== null) {
      const interruptible = awaitOrphanInterruptible({
        ipcPath,
        isAlive: () => isAlive(pid),
      });
      reportInterruptibleWait(interruptible);
      await interruptible;
    }
    signalProcess(pid, "SIGINT");
    return true;
  }
  if (method === "await-supervisor") return true;
  return (
    supervisor !== undefined &&
    (await interruptOnWindows(pid, supervisor, client))
  );
}

/**
 * @param target - The orphan's client and grace period.
 * @returns How long a supervisor may take to stop its child: a geth may
 *   still wait for its ready log; Nimbus is interruptible at once.
 */
function supervisorWaitMs(target: OrphanTarget): number {
  const readyWaitMs =
    target.client === "geth" ? GETH_READY_WAIT_MS + GETH_READY_MARGIN_MS : 0;
  return readyWaitMs + target.gracefulTimeoutMs + SUPERVISOR_EXIT_MARGIN_MS;
}

/**
 * Stops a client left running by an earlier app process that died without
 * stopping it, so the new one does not fail on the data directory lock (#73)
 * and a Nimbus never holds the validator keys twice. Only a process whose
 * command line proves it is our client is signalled; anything else (a reused
 * PID) is left alone and the stale record is dropped.
 * @param target - See OrphanTarget.
 * @returns Once no recorded client can still hold its data: whether one of
 *   ours was running until now (a Nimbus may have run the key, L4).
 * @throws When the recorded process lives but its command line cannot be
 *   read, when the client cannot be signalled (e.g. EPERM), or when it is
 *   still running after the kill; its record is kept for the next start.
 */
export async function stopOrphanedNode(target: OrphanTarget): Promise<boolean> {
  const { client, root } = target;
  const file = pidFilePath(client, root);
  let pid: number | null;
  try {
    pid = parsePidFile(readFileSync(file, "utf8"));
  } catch {
    return false;
  }

  const commandLine = pid === null ? null : await readCommandLine(pid);
  let isOurs = false;
  if (
    pid !== null &&
    commandLine !== null &&
    isOwnNodeCommandLine(commandLine, client, root, process.platform)
  ) {
    isOurs = true;
    console.warn(
      `[node:orphan] Stopping ${client} ${pid} left by a previous run`,
    );
    const method = orphanStopMethod(commandLine, process.platform);
    const isStopping = await beginOrphanStop(pid, commandLine, method, target);
    const waitMs =
      method === "await-supervisor"
        ? supervisorWaitMs(target)
        : target.gracefulTimeoutMs;
    if (!isStopping || !(await waitForExit(pid, waitMs))) {
      console.warn(
        `[node:orphan] ${client} ${pid} is still running; killing it`,
      );
      signalProcess(pid, "SIGKILL");
      if (!(await waitForExit(pid, KILL_SETTLE_TIMEOUT_MS))) {
        throw new Error(`${client} ${pid} is still running after SIGKILL`);
      }
    }
  }
  rmSync(file, { force: true });
  return isOurs;
}

/**
 * Stops the orphans in the given order, each confirmed gone before the next
 * (doc 2.3: Nimbus first, it holds the validator keys; then geth).
 * @param targets - The orphans to stop, in order.
 * @param stopOne - Stops one orphan; tests pass a fake.
 * @returns The targets that had a client of ours running.
 * @throws What stopping one threw; the later ones are not touched.
 */
export async function stopNodeOrphans(
  targets: readonly OrphanTarget[],
  stopOne: (target: OrphanTarget) => Promise<boolean> = stopOrphanedNode,
): Promise<readonly OrphanTarget[]> {
  const stopped: OrphanTarget[] = [];
  for (const target of targets) {
    if (await stopOne(target)) stopped.push(target);
  }
  return stopped;
}
