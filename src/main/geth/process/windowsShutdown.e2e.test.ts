// geth shutdown check with the pinned geth (#97; doc 1.5 row D). The test
// installs it the app's way (ensureNodeBinary: pins.json, sha256 checks) into
// <userData>/node/bin, and every spawn verifies it again, as in the app. It
// makes its chain with its own post-merge genesis
// (windowsShutdown.genesis.json). Stops geth through every path the app uses,
// and ends "the app" the ways it can die, then proves each stop was clean:
// geth logs "Got interrupt, shutting down" and "Blockchain stopped", and its
// next start reports no "Unclean shutdown detected". (geth 1.17 writes its
// unclean-shutdown marker without syncing, so on an idle test chain a kill
// loses the marker too: "Blockchain stopped" is the evidence that counts.)
// Each scenario runs on a fresh test chain (chain id 19129 + n, dead loopback
// bootnode, no consensus client, so no blocks).
//
// Runs only with GETH_SHUTDOWN_E2E=1: the windows-geth-check workflow
// (windows-geth-check and linux-geth-check jobs, which replace the 1.x
// AppImage signal matrix), or locally. GETH_SHUTDOWN_USER_DATA picks the
// userData folder (a temporary one by default); GETH_SHUTDOWN_EVIDENCE_DIR
// receives every scenario's geth log and results.json.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const sink = await vi.hoisted(async () => {
  const { mkdirSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join: joinPath } = await import("node:path");
  const userData = process.env.GETH_SHUTDOWN_USER_DATA;
  if (userData) mkdirSync(userData, { recursive: true });
  return {
    root: userData || mkdtempSync(joinPath(tmpdir(), "cointmu-shutdown-")),
    lines: [] as string[],
  };
});

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({
  app: {
    getPath: () => sink.root,
    getAppPath: () => process.cwd(),
    isPackaged: false,
  },
  BrowserWindow: { getAllWindows: () => [] },
}));
vi.mock("../../explorerIndex/explorerIndexService", () => ({
  startExplorerIndex: () => {},
  stopExplorerIndex: async () => {},
  requestIndexRebuild: () => {},
}));
vi.mock("../../diagnostics/logging", () => ({
  gethLog: { info: (line: string) => sink.lines.push(line) },
}));
// The app runs light mode only until phase 10; this check drives the full
// mode's geth lifecycle.
vi.mock("../../network/nodeMode", () => ({
  NodeMode: { LIGHT: "light", FULL: "full" },
  getNodeMode: () => "full",
}));
// This check runs geth without Nimbus, so a restart in the mocked full mode
// is geth's stop and spawn; the real wiring would load Sentry, which needs
// the real Electron.
vi.mock("../../node/fullStartupWiring", () => ({
  restartFullNode: async (store: AppStore) => {
    const geth = await import("./gethProcess");
    await geth.killGethProcess();
    await geth.spawnGethProcess(store);
  },
  // No switch to full runs in this check.
  isFullStackStarting: () => false,
}));
vi.mock("../../diagnostics/gethReporting", () => ({
  recordGethLine: () => {},
  reportBootnodeConfigProblem: () => {},
  reportBootnodeSource: () => {},
}));

import { killGethProcess, spawnGethProcess } from "./gethProcess";
import type { AppStore } from "../../store/appStore";
import { watcherCommand } from "./gethWatcherProcess";
import { getGethIpcPath, prepareGethIpcEndpoint } from "./ipcEndpointLifecycle";
import { ensureNodeBinary, nodeBinRoot } from "../../nodeBinaries";
import { gethDataDir, loadNetworkId, nodeRoot } from "./networkConfig";
import { nodeLaunchCommand } from "./nodeSupervisor";
import { writeNodePidFile } from "./nodePidFile";
import { restartNodeByUser } from "./nodeRestart";
import { runNodeStartup } from "./nodeStartup";
import { GETH_GRACEFUL_TIMEOUT_MS, stopOrphanedNode } from "./orphanedGeth";
import { GETH_READY_WAIT_MS } from "./gethReadiness";
import { findAvailableP2pPort, getAuthRpcPort, getRpcPort } from "./ports";
import {
  FAKE_MAIN,
  isAlive,
  makeTestStore,
  windowsChildPids,
  type FakeMainLaunch,
} from "./windowsShutdown.fixtures";
import { callGethRpc } from "../rpc/rpcUtils";

const IS_ENABLED = process.env.GETH_SHUTDOWN_E2E === "1";
const IS_WINDOWS = process.platform === "win32";
const EVIDENCE_DIR =
  process.env.GETH_SHUTDOWN_EVIDENCE_DIR || join(sink.root, "evidence");
const TEST_CHAIN_BASE = 19129;
const READY_LINE = "Started P2P networking";
// geth logs this and READY_LINE in either order; admin_* needs the pipe open.
const IPC_READY_LINE = "IPC endpoint opened";
const INTERRUPT_LINE = "Got interrupt, shutting down";
// geth's last shutdown step: the chain database closed after an interrupt.
const STOPPED_LINE = "Blockchain stopped";
const UNCLEAN_LINE = "Unclean shutdown detected";
const READY_TIMEOUT_MS = 90_000;
const INSTALL_TIMEOUT_MS = 600_000;
const SCENARIO_TIMEOUT_MS = 240_000;
const POLL_MS = 200;
const DEFAULT_P2P_PORT = 30303;
// Where resolveSupervisorPath() points in an unpackaged run (app path = cwd).
const SUPERVISOR = join(
  process.cwd(),
  "resources",
  "bin",
  "win",
  "node-supervisor.exe",
);
// The pinned geth, installed in beforeAll.
let gethBinary = "";
const TEST_GENESIS = join(
  dirname(fileURLToPath(import.meta.url)),
  "windowsShutdown.genesis.json",
);

const execFileAsync = promisify(execFile);

interface Verdict {
  scenario: string;
  interrupted: boolean;
  /** geth logged STOPPED_LINE: it finished its shutdown, nobody killed it. */
  stopped: boolean;
  uncleanOnNextStart: number;
  stopMs: number;
  isMeasuredOnly: boolean;
}

interface FakeMain {
  main: ChildProcess;
  /** geth, or on Windows the supervisor running it. */
  childPid: number;
  gethPid: number;
}

type MainKiller = (main: ChildProcess) => Promise<void>;

const store = makeTestStore();
const verdicts: Verdict[] = [];
const fakeMains: ChildProcess[] = [];
let chainIndex = 0;

function sleep(durationMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}

async function waitUntil(
  condition: () => boolean,
  what: string,
): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error(`timed out: ${what}`);
    await sleep(POLL_MS);
  }
}

function linesSince(from: number, text: string): number {
  return sink.lines.slice(from).filter((line) => line.includes(text)).length;
}

async function waitForLine(from: number, text: string): Promise<void> {
  await waitUntil(() => linesSince(from, text) > 0, `"${text}"`);
}

/** geth is up with its IPC endpoint and, as required, has no peers. */
async function expectReadyAndIsolated(from: number): Promise<void> {
  await waitForLine(from, READY_LINE);
  await waitForLine(from, IPC_READY_LINE);
  const peers = await callGethRpc(getRpcPort(), "admin_peers");
  expect(peers).toEqual([]);
}

/** Ends the app's launch-time startup (#158), which gates restartNodeByUser. */
async function openStartupGate(): Promise<void> {
  const skip = async (): Promise<void> => undefined;
  await runNodeStartup({
    stopOrphan: skip,
    prepareIpc: skip,
    spawn: skip,
    spawnNimbus: skip,
  });
}

/**
 * Makes a fresh test chain in an empty datadir: the test genesis with this
 * chain id, then `geth init`.
 */
async function initTestChain(datadir: string, chainId: number): Promise<void> {
  const genesis = JSON.parse(await readFile(TEST_GENESIS, "utf8"));
  genesis.config.chainId = chainId;
  await rm(datadir, { recursive: true, force: true });
  await mkdir(datadir, { recursive: true });
  const genesisFile = join(datadir, "genesis-test.json");
  await writeFile(genesisFile, JSON.stringify(genesis));
  await execFileAsync(gethBinary, ["--datadir", datadir, "init", genesisFile], {
    windowsHide: true,
  });
}

async function startFreshChain(): Promise<void> {
  const chainId = TEST_CHAIN_BASE + chainIndex++;
  process.env.GETH_NETWORK_ID = String(chainId);
  loadNetworkId();
  await initTestChain(gethDataDir(), chainId);
}

/** Starts geth the app's way and returns where its log begins. */
async function startNode(): Promise<number> {
  const from = sink.lines.length;
  await spawnGethProcess(store);
  await expectReadyAndIsolated(from);
  return from;
}

async function collect(
  scenario: string,
  stopFrom: number,
  stopMs: number,
): Promise<Verdict> {
  const interrupted = linesSince(stopFrom, INTERRUPT_LINE) > 0;
  const stopped = linesSince(stopFrom, STOPPED_LINE) > 0;
  const nextFrom = await startNode();
  const verdict = {
    scenario,
    interrupted,
    stopped,
    uncleanOnNextStart: linesSince(nextFrom, UNCLEAN_LINE),
    stopMs,
    isMeasuredOnly: false,
  };
  await killGethProcess();
  await writeFile(
    join(EVIDENCE_DIR, `geth-${scenario}.log`),
    sink.lines.join("\n"),
  );
  sink.lines.length = 0;
  verdicts.push(verdict);
  return verdict;
}

function expectVerdict(verdict: Verdict): void {
  expect(verdict).toMatchObject({
    interrupted: true,
    stopped: true,
    uncleanOnNextStart: 0,
  });
}

function captureOutput(stream: NodeJS.ReadableStream | null): void {
  let pending = "";
  stream?.on("data", (data: Buffer) => {
    const parts = (pending + data.toString()).split("\n");
    pending = parts.pop() ?? "";
    sink.lines.push(...parts);
  });
}

/** The flags spawnGethProcess passes (HTTP-RPC off). */
async function gethArgs(): Promise<string[]> {
  const ipcPath = getGethIpcPath();
  if (ipcPath === null) throw new Error("no IPC endpoint");
  const bootnodes = store.get("network.bootnodes") as string[];
  return [
    "--networkid",
    String(process.env.GETH_NETWORK_ID),
    "--datadir",
    gethDataDir(),
    "--port",
    String(await findAvailableP2pPort(DEFAULT_P2P_PORT)),
    "--verbosity",
    "3",
    "--syncmode",
    "full",
    "--authrpc.addr",
    "127.0.0.1",
    "--authrpc.port",
    String(getAuthRpcPort()),
    "--ipcpath",
    ipcPath,
    "--bootnodes",
    bootnodes[0],
  ];
}

/** Starts a fake main process that starts geth like the app (see fixtures). */
async function startFakeMain(isDetached: boolean): Promise<FakeMain> {
  const launch = nodeLaunchCommand({
    child: "geth",
    binaryPath: gethBinary,
    childArgs: await gethArgs(),
    platform: process.platform,
    graceMs: GETH_GRACEFUL_TIMEOUT_MS,
    readyWaitMs: GETH_READY_WAIT_MS,
    supervisor: SUPERVISOR,
  });
  const plan: FakeMainLaunch = {
    ...launch,
    watcher: IS_WINDOWS ? null : watcherCommand(),
    graceMs: GETH_GRACEFUL_TIMEOUT_MS,
    readyWaitMs: GETH_READY_WAIT_MS,
  };
  const dir = join(sink.root, "fake-main");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "fake-main.js"), FAKE_MAIN);
  const from = sink.lines.length;
  const main = spawn(
    process.execPath,
    [join(dir, "fake-main.js"), JSON.stringify(plan)],
    { stdio: ["ignore", "pipe", "ignore", "pipe"], detached: isDetached },
  );
  fakeMains.push(main);
  captureOutput(main.stdio[3] as NodeJS.ReadableStream | null);
  const childPid = Number(
    await new Promise((resolve) => main.stdout?.once("data", resolve)),
  );
  await expectReadyAndIsolated(from);
  const gethPid = launch.isSupervised
    ? (await windowsChildPids(childPid))[0]
    : childPid;
  return { main, childPid, gethPid };
}

/** The next start's stop of a 2.0 geth orphan, as stopNodeOrphansAtStart does. */
function stopGethOrphan(): Promise<boolean> {
  return stopOrphanedNode({
    client: "geth",
    root: nodeRoot(),
    gracefulTimeoutMs: GETH_GRACEFUL_TIMEOUT_MS,
    supervisor: SUPERVISOR,
  });
}

async function timeUntilGone(pid: number, startedAt: number): Promise<number> {
  await waitUntil(() => !isAlive(pid), `geth ${pid} to exit`);
  return Date.now() - startedAt;
}

const terminate: MainKiller = async (main) => {
  main.kill();
};

const taskkill =
  (flags: string[]): MainKiller =>
  async (main) => {
    await execFileAsync("taskkill", [...flags, "/PID", String(main.pid)]);
  };

/** The main process dies (killer); returns the verdict on how geth ended. */
async function killFakeMain(
  scenario: string,
  isDetached: boolean,
  kill: MainKiller,
): Promise<Verdict> {
  await startFreshChain();
  const { main, gethPid } = await startFakeMain(isDetached);
  const stopFrom = sink.lines.length;
  const startedAt = Date.now();

  await kill(main);

  const stopMs = await timeUntilGone(gethPid, startedAt);
  return collect(scenario, stopFrom, stopMs);
}

describe.runIf(IS_ENABLED)("geth shutdown", () => {
  beforeAll(async () => {
    await mkdir(EVIDENCE_DIR, { recursive: true });
    // The pinned geth the app's way; Node's fetch stands in for Electron's.
    gethBinary = await ensureNodeBinary("geth", {
      binRoot: nodeBinRoot(sink.root),
      confirmDownload: async () => true,
      fetchImpl: (url, init) => fetch(url, init),
    });
    await prepareGethIpcEndpoint(store);
    await openStartupGate();
  }, INSTALL_TIMEOUT_MS);

  afterAll(async () => {
    await killGethProcess();
    fakeMains.forEach((main) => main.kill());
    await writeFile(
      join(EVIDENCE_DIR, "results.json"),
      JSON.stringify({ gethBinary, verdicts }, null, 2),
    );
    console.table(verdicts);
  });

  it(
    "S1 killGethProcess (quit, recovery, settings restart, update)",
    async () => {
      await startFreshChain();
      await startNode();
      const stopFrom = sink.lines.length;
      const startedAt = Date.now();

      await killGethProcess();

      expectVerdict(await collect("S1-kill", stopFrom, Date.now() - startedAt));
    },
    SCENARIO_TIMEOUT_MS,
  );

  it(
    "S2 restartNodeByUser",
    async () => {
      await startFreshChain();
      await startNode();
      const stopFrom = sink.lines.length;

      restartNodeByUser(store);
      await waitForLine(stopFrom, READY_LINE);

      const verdict = {
        scenario: "S2-restart",
        interrupted: linesSince(stopFrom, INTERRUPT_LINE) > 0,
        stopped: linesSince(stopFrom, STOPPED_LINE) > 0,
        uncleanOnNextStart: linesSince(stopFrom, UNCLEAN_LINE),
        stopMs: -1,
        isMeasuredOnly: false,
      };
      await killGethProcess();
      await writeFile(
        join(EVIDENCE_DIR, "geth-S2-restart.log"),
        sink.lines.join("\n"),
      );
      sink.lines.length = 0;
      verdicts.push(verdict);
      expectVerdict(verdict);
    },
    SCENARIO_TIMEOUT_MS,
  );

  it.each([
    ["S3-main-terminated", false],
    ["S3b-main-terminated-no-console", true],
  ])(
    "%s: geth stops cleanly when the main process dies",
    async (scenario, isDetached) => {
      expectVerdict(await killFakeMain(scenario, isDetached, terminate));
    },
    SCENARIO_TIMEOUT_MS,
  );

  it.runIf(IS_WINDOWS)(
    "S5 taskkill /F on the main process (End Task on it)",
    async () => {
      const verdict = await killFakeMain(
        "S5-taskkill",
        false,
        taskkill(["/F"]),
      );
      expectVerdict(verdict);
    },
    SCENARIO_TIMEOUT_MS,
  );

  // Kills geth itself, which nothing can make clean; recorded, not asserted.
  it.runIf(IS_WINDOWS)(
    "S6 taskkill /T /F on the main process tree (measured only)",
    async () => {
      const verdict = await killFakeMain(
        "S6-taskkill-tree",
        false,
        taskkill(["/T", "/F"]),
      );
      verdict.isMeasuredOnly = true;
    },
    SCENARIO_TIMEOUT_MS,
  );

  it(
    "S4a stopOrphanedNode on a PID file naming the supervisor",
    async () => {
      await startFreshChain();
      const { main, childPid, gethPid } = await startFakeMain(false);
      main.kill();
      writeNodePidFile("geth", nodeRoot(), childPid);
      const stopFrom = sink.lines.length;
      const startedAt = Date.now();

      await stopGethOrphan();

      const stopMs = await timeUntilGone(gethPid, startedAt);
      expectVerdict(await collect("S4a-orphan-supervisor", stopFrom, stopMs));
    },
    SCENARIO_TIMEOUT_MS,
  );

  it(
    "S4b stopOrphanedNode on a PID file naming geth (no supervisor)",
    async () => {
      await startFreshChain();
      const from = sink.lines.length;
      const geth = spawn(gethBinary, await gethArgs(), {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      captureOutput(geth.stdout);
      captureOutput(geth.stderr);
      await expectReadyAndIsolated(from);
      if (geth.pid === undefined) throw new Error("geth did not start");
      writeNodePidFile("geth", nodeRoot(), geth.pid);
      const stopFrom = sink.lines.length;
      const startedAt = Date.now();

      await stopGethOrphan();

      const stopMs = await timeUntilGone(geth.pid, startedAt);
      expectVerdict(await collect("S4b-orphan-geth", stopFrom, stopMs));
    },
    SCENARIO_TIMEOUT_MS,
  );
});
