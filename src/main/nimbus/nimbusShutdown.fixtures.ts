// Pieces for nimbusShutdown.e2e.test.ts: the listening sockets of this
// machine, a dead loopback bootnode for geth, and a stand-in app main process
// that starts the clients and can be killed without the test dying.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Wallet } from "ethers";

// Nothing listens there, so geth finds no peers and never falls back to its
// built-in mainnet bootnodes.
const DEAD_BOOTNODE_PORT = 30399;
const LISTENERS_TIMEOUT_MS = 20_000;
const LOOPBACK = new Set(["127.0.0.1", "::1"]);

const execFileAsync = promisify(execFile);

export interface Listener {
  readonly address: string;
  readonly port: number;
}

/** @returns geth's --bootnodes with one valid enode nothing answers. */
export function deadBootnodeArgs(): string[] {
  const publicKey = Wallet.createRandom().signingKey.publicKey.slice(4);
  return [
    "--bootnodes",
    `enode://${publicKey}@127.0.0.1:${DEAD_BOOTNODE_PORT}`,
  ];
}

/** @returns Whether a listener's address is loopback only. */
export function isLoopback(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  return LOOPBACK.has(bare) || bare.startsWith("127.");
}

/** Parses `ss -ltunH` lines: netid state recv-q send-q local peer. */
export function parseSs(text: string): Listener[] {
  return text
    .split("\n")
    .map((line) => line.trim().split(/\s+/)[4])
    .filter((local): local is string => local !== undefined)
    .map((local) => {
      const colon = local.lastIndexOf(":");
      return {
        address: local.slice(0, colon),
        port: Number(local.slice(colon + 1)),
      };
    });
}

const WINDOWS_LISTENERS = [
  "@(Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort)",
  "+ @(Get-NetUDPEndpoint | Select-Object LocalAddress,LocalPort)",
  "| ConvertTo-Json -Compress",
].join(" ");

/** @returns Every TCP listener and UDP endpoint on this machine. */
export async function listListeners(): Promise<Listener[]> {
  if (process.platform !== "win32") {
    const { stdout } = await execFileAsync("ss", ["-ltunH"], {
      timeout: LISTENERS_TIMEOUT_MS,
    });
    return parseSs(stdout);
  }
  const { stdout } = await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-Command", WINDOWS_LISTENERS],
    { timeout: LISTENERS_TIMEOUT_MS, windowsHide: true },
  );
  const rows = JSON.parse(stdout) as {
    LocalAddress: string;
    LocalPort: number;
  }[];
  return rows.map((row) => ({
    address: row.LocalAddress,
    port: row.LocalPort,
  }));
}

/** One client the fake main starts, as the app would. */
export interface ParentChild {
  readonly file: string;
  readonly args: readonly string[];
  readonly isSupervised: boolean;
  readonly pidFile: string;
  readonly logFile: string;
}

/**
 * A main process stand-in: starts each child like the app (the supervisor
 * gets a stdin pipe and runs detached), records its PID file, then idles
 * until it is killed. Run as `node -e FAKE_PARENT <plan JSON>`.
 */
export const FAKE_PARENT = `
const { spawn } = require("node:child_process");
const { openSync, writeFileSync } = require("node:fs");
for (const c of JSON.parse(process.argv[1])) {
  const log = openSync(c.logFile, "a");
  const child = spawn(c.file, c.args, {
    stdio: [c.isSupervised ? "pipe" : "ignore", log, log],
    detached: c.isSupervised,
    windowsHide: true,
  });
  writeFileSync(c.pidFile, String(child.pid));
}
setInterval(() => {}, 1 << 30);
`;

/** @returns Whether a process with this PID runs. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: it runs, under another user; ESRCH: it is gone.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}
