import type { ChildProcess, SpawnOptions } from "node:child_process";
import type { Readable } from "node:stream";
import type { NodeLaunch } from "../geth/process/nodeLaunch";
import { nodeLaunchCommand } from "../geth/process/nodeSupervisor";
import {
  removeNodePidFile,
  writeNodePidFile,
} from "../geth/process/nodePidFile";
import {
  NIMBUS_GRACEFUL_TIMEOUT_MS,
  SUPERVISOR_EXIT_MARGIN_MS,
} from "../geth/process/orphanedGeth";

// Nimbus can be interrupted at once (doc 2.3), so the supervisor need not wait.
const NIMBUS_READY_WAIT_MS = 0;

export type SpawnFn = (
  file: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess;

export interface NimbusSpawnOptions {
  readonly args: readonly string[];
  /** `<userData>/node`, where nimbus.pid lives. */
  readonly nodeRoot: string;
  /** The pinned binary, sha256 checked again; null when it is not usable. */
  readonly resolveLaunch: () => Promise<NodeLaunch | null>;
  readonly spawn: SpawnFn;
  readonly platform: NodeJS.Platform;
  readonly supervisor: string;
  readonly onLine: (line: string) => void;
}

export interface NimbusHandle {
  readonly pid: number;
  /** Resolves with the exit code (null when a signal ended it). */
  readonly exited: Promise<number | null>;
  /** Interrupts, waits NIMBUS_GRACEFUL_TIMEOUT_MS, then kills. */
  readonly stop: () => Promise<void>;
}

/** Passes complete lines on; a line split across chunks is joined first. */
function forwardLines(stream: Readable | null, onLine: (line: string) => void) {
  let rest = "";
  stream?.on("data", (chunk: Buffer) => {
    const lines = (rest + chunk.toString()).split("\n");
    rest = lines.pop() ?? "";
    lines.forEach(onLine);
  });
}

function stopper(
  proc: ChildProcess,
  isSupervised: boolean,
  exited: Promise<number | null>,
): () => Promise<void> {
  return async () => {
    if (proc.exitCode !== null && proc.exitCode !== undefined) return;
    const kill = (): void => {
      proc.kill("SIGKILL");
    };
    let killTimer: NodeJS.Timeout;
    if (isSupervised) {
      // The supervisor sends Nimbus its interrupt when its stdin closes.
      killTimer = setTimeout(
        kill,
        NIMBUS_GRACEFUL_TIMEOUT_MS + SUPERVISOR_EXIT_MARGIN_MS,
      );
      proc.stdin?.destroy();
    } else {
      killTimer = setTimeout(kill, NIMBUS_GRACEFUL_TIMEOUT_MS);
      proc.kill("SIGINT");
    }
    await exited;
    clearTimeout(killTimer);
  };
}

/**
 * Spawns the pinned Nimbus beacon node (design 2.3 step 5); on Windows through
 * node-supervisor, which stops it cleanly even when the app dies.
 * @param opts - See NimbusSpawnOptions.
 * @returns The running Nimbus, or null when its binary failed the check.
 */
export async function spawnNimbus(
  opts: NimbusSpawnOptions,
): Promise<NimbusHandle | null> {
  const launch = await opts.resolveLaunch();
  if (launch === null) return null;
  const command = nodeLaunchCommand({
    child: "nimbus",
    binaryPath: launch.binaryPath,
    childArgs: [...opts.args],
    platform: opts.platform,
    graceMs: NIMBUS_GRACEFUL_TIMEOUT_MS,
    readyWaitMs: NIMBUS_READY_WAIT_MS,
    supervisor: opts.supervisor,
  });
  if (opts.platform === "win32" && !command.isSupervised) {
    console.warn(
      "[nimbus:spawn] node-supervisor.exe is missing; every Nimbus stop will be a hard kill",
    );
  }
  const proc = opts.spawn(command.file, command.args, {
    stdio: [command.isSupervised ? "pipe" : "ignore", "pipe", "pipe"],
    detached: command.isSupervised,
    windowsHide: true,
    env: launch.env,
  });
  const pid = proc.pid ?? -1;
  writeNodePidFile("nimbus", opts.nodeRoot, pid);
  forwardLines(proc.stdout, opts.onLine);
  forwardLines(proc.stderr, opts.onLine);
  const exited = new Promise<number | null>((resolve) => {
    proc.once("exit", (code: number | null) => {
      removeNodePidFile("nimbus", opts.nodeRoot, pid);
      resolve(code);
    });
    // A process that never started emits "error" and no "exit".
    proc.once("error", (err) => {
      console.error("[nimbus:spawn] Nimbus did not start:", err);
      removeNodePidFile("nimbus", opts.nodeRoot, pid);
      resolve(null);
    });
  });
  return { pid, exited, stop: stopper(proc, command.isSupervised, exited) };
}
