// Full-mode lifecycle check with the pinned geth and Nimbus (phase 10a, R12).
// Installs both the app's way (ensureNodeBinary), prepares the node files
// (Task A4) and runs them with the devnet chain config and the app's
// arguments (Tasks A3, A5), with no peers: geth gets a dead loopback
// bootnode and Nimbus no bootstrap ENR, so nothing leaves the machine and no
// block is made. Checks readiness, which ports listen beyond loopback, the
// keymanager token, the stop order with its log evidence, the orphan stop,
// and on Windows that CTRL_C, not CTRL_BREAK, stops Nimbus cleanly (Task A10).
//
// Runs only with NIMBUS_E2E=1: the windows-nimbus-check and linux-nimbus-check
// jobs, or locally. NIMBUS_E2E_USER_DATA picks the userData folder (a
// temporary one by default); NIMBUS_E2E_EVIDENCE_DIR receives the logs and
// results.json.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir(), isPackaged: false },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { buildGethPosArgs } from "../geth/process/gethArgs";
import { ensureGethGenesis } from "../geth/process/gethGenesis";
import { createGethReadiness } from "../geth/process/gethReadiness";
import { stopProcess } from "../geth/process/gethStop";
import { nodeLaunchCommand } from "../geth/process/nodeSupervisor";
import { pidFilePath } from "../geth/process/nodePidFile";
import {
  GETH_GRACEFUL_TIMEOUT_MS,
  NIMBUS_GRACEFUL_TIMEOUT_MS,
  stopNodeOrphans,
  stopOrphanedNode,
  type OrphanTarget,
} from "../geth/process/orphanedGeth";
import {
  findAvailableP2pPort,
  getAuthRpcPort,
  getNimbusPorts,
  getRpcPort,
  resolveGethPorts,
  resolveNimbusPorts,
} from "../geth/process/ports";
import { DEVNET } from "../network/networkProfiles";
import { ensureNodeBinary, nodeBinRoot } from "../nodeBinaries";
import { NIMBUS_READY_TIMEOUT_MS } from "../node/fullStartup";
import { stopFullNode } from "../node/fullStop";
import { prepareNodeFiles, type NodeFiles } from "../node/nodeFiles";
import { buildNimbusArgs } from "./nimbusArgs";
import { spawnNimbus, type NimbusHandle } from "./nimbusProcess";
import { waitForNimbusHealth } from "./nimbusReadiness";
import {
  deadBootnodeArgs,
  FAKE_PARENT,
  isAlive,
  isLoopback,
  listListeners,
  type ParentChild,
} from "./nimbusShutdown.fixtures";

const IS_ENABLED = process.env.NIMBUS_E2E === "1";
const IS_WINDOWS = process.platform === "win32";
const USER_DATA =
  process.env.NIMBUS_E2E_USER_DATA ||
  mkdtempSync(join(tmpdir(), "cointmu-nimbus-e2e-"));
const NODE_ROOT = join(USER_DATA, "node");
const EVIDENCE_DIR =
  process.env.NIMBUS_E2E_EVIDENCE_DIR || join(USER_DATA, "evidence");
const SUPERVISOR = join(
  process.cwd(),
  "resources",
  "bin",
  "win",
  "node-supervisor.exe",
);
const CHAIN_CONFIG = join(__dirname, "..", "network", "chain-config", "devnet");

// Nimbus v26.11.2, beacon_chain/nimbus_beacon_node.nim: the run loop logs
// `notice "Shutting down", reason` once ProcessState sees SIGINT (L2329), and
// node.stop() ends with `notice "Databases closed"` (L2243).
// https://github.com/status-im/nimbus-eth2/blob/v26.11.2/beacon_chain/nimbus_beacon_node.nim
const NIMBUS_STOPPING_LINE = "Shutting down";
const NIMBUS_STOPPED_LINE = "Databases closed";
// geth's phase 9 evidence (windowsShutdown.e2e.test.ts).
const GETH_INTERRUPT_LINE = "Got interrupt";
const GETH_STOPPED_LINE = "Blockchain stopped";
const INSTALL_TIMEOUT_MS = 600_000;
const SCENARIO_TIMEOUT_MS = 600_000;
const POLL_MS = 250;
const PARENT_EXIT_MS = 10_000;

const execFileAsync = promisify(execFile);

interface Stack {
  readonly files: NodeFiles;
  readonly geth: ChildProcess;
  readonly gethLines: string[];
  readonly nimbusLines: string[];
  readonly nimbus: NimbusHandle;
  /** geth's stop the app uses (stopProcess with its readiness). */
  readonly stopGeth: () => Promise<void>;
}

let gethBinary = "";
let nimbusBinary = "";
let files: NodeFiles;
const results: Record<string, unknown> = {};

function gethArgs(p2pPort: number): string[] {
  return [
    ...buildGethPosArgs({
      chainId: DEVNET.chainId,
      dataDir: join(NODE_ROOT, "geth"),
      p2pPort,
      httpPort: getRpcPort(),
      authRpcPort: getAuthRpcPort(),
      jwtPath: files.jwtPath,
      ipcPath: IS_WINDOWS
        ? `\\\\.\\pipe\\cointmu-nimbus-e2e-${process.pid}`
        : join(NODE_ROOT, "g.ipc"),
      maxPeers: 4,
      verbosity: "3",
    }),
    ...deadBootnodeArgs(),
  ];
}

function nimbusArgs(): string[] {
  return buildNimbusArgs({
    files,
    authRpcPort: getAuthRpcPort(),
    ports: getNimbusPorts(),
    bootstrapEnrs: [],
    feeRecipient: null,
    checkpoint: null,
  });
}

function collectLines(
  proc: ChildProcess,
  lines: string[],
  onLine: (line: string) => void,
): void {
  const take = (chunk: Buffer): void => {
    const added = chunk.toString().split("\n");
    lines.push(...added);
    added.forEach(onLine);
  };
  proc.stdout?.on("data", take);
  proc.stderr?.on("data", take);
}

async function waitUntil(check: () => boolean, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

async function waitUntilAsync(
  check: () => Promise<boolean>,
  timeoutMs: number,
) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

function waitHealthy(): Promise<void> {
  return waitForNimbusHealth({
    url: `http://127.0.0.1:${getNimbusPorts().rest}`,
    timeoutMs: NIMBUS_READY_TIMEOUT_MS,
    fetch,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: Date.now,
  });
}

async function startStack(): Promise<Stack> {
  await resolveGethPorts();
  await resolveNimbusPorts();
  const p2p = await findAvailableP2pPort(30303, [getNimbusPorts().p2p]);
  const launch = nodeLaunchCommand({
    child: "geth",
    binaryPath: gethBinary,
    childArgs: gethArgs(p2p),
    platform: process.platform,
    graceMs: GETH_GRACEFUL_TIMEOUT_MS,
    readyWaitMs: 0,
    supervisor: SUPERVISOR,
  });
  const geth = spawn(launch.file, launch.args, {
    stdio: [launch.isSupervised ? "pipe" : "ignore", "pipe", "pipe"],
    detached: launch.isSupervised,
    windowsHide: true,
  });
  const gethLines: string[] = [];
  const readiness = createGethReadiness();
  collectLines(geth, gethLines, (line) => readiness.observe(line));
  await readiness.untilInterruptible();
  const nimbusLines: string[] = [];
  const nimbus = await spawnNimbus({
    args: nimbusArgs(),
    nodeRoot: NODE_ROOT,
    resolveLaunch: async () => ({ binaryPath: nimbusBinary, env: process.env }),
    spawn,
    platform: process.platform,
    supervisor: SUPERVISOR,
    onLine: (line) => nimbusLines.push(line),
  });
  if (nimbus === null) throw new Error("Nimbus did not start");
  return {
    files,
    geth,
    gethLines,
    nimbusLines,
    nimbus,
    stopGeth: () => stopProcess(geth, readiness),
  };
}

async function saveLog(name: string, lines: readonly string[]) {
  await writeFile(join(EVIDENCE_DIR, name), lines.join("\n"));
}

/** The token user and the ACLs Nimbus checks (one ACE: that user, OI|CI, F). */
async function saveAcls(prepared: NodeFiles) {
  const run = async (file: string, args: string[]) =>
    (await execFileAsync(file, args, { windowsHide: true })).stdout;
  const dirs = [prepared.nimbusDataDir, prepared.holdDir];
  const acls = await Promise.all(dirs.map((dir) => run("icacls", [dir])));
  await saveLog("acl.txt", [await run("whoami", ["/user"]), ...acls]);
}

describe.runIf(IS_ENABLED)("Nimbus and geth lifecycle", () => {
  beforeAll(async () => {
    await mkdir(EVIDENCE_DIR, { recursive: true });
    const deps = {
      binRoot: nodeBinRoot(USER_DATA),
      confirmDownload: async () => true,
      fetchImpl: (url: string, init?: RequestInit) => fetch(url, init),
    };
    gethBinary = await ensureNodeBinary("geth", deps);
    nimbusBinary = await ensureNodeBinary("nimbus", deps);
    files = await prepareNodeFiles(
      NODE_ROOT,
      { ...DEVNET, endpoints: [] },
      CHAIN_CONFIG,
    );
    if (IS_WINDOWS) await saveAcls(files);
    await ensureGethGenesis({
      binaryPath: gethBinary,
      dataDir: join(NODE_ROOT, "geth"),
      genesisPath: files.genesisJsonPath,
      run: async (file, args) => {
        await execFileAsync(file, [...args], { windowsHide: true });
      },
    });
  }, INSTALL_TIMEOUT_MS);

  afterAll(async () => {
    await writeFile(
      join(EVIDENCE_DIR, "results.json"),
      JSON.stringify({ gethBinary, nimbusBinary, results }, null, 2),
    );
    console.table(results);
  });

  it(
    "starts, binds only P2P beyond loopback, guards the keymanager, and stops Nimbus before geth",
    async () => {
      const startedAt = Date.now();
      const stack = await startStack();
      try {
        await waitHealthy();
      } catch (error) {
        // A running geth would hold the datadir for the next scenario.
        await stopFullNode({ nimbus: stack.nimbus, stopGeth: stack.stopGeth });
        await saveLog("nimbus-main.log", stack.nimbusLines);
        await saveLog("geth-main.log", stack.gethLines);
        throw error;
      }
      results.readyMs = Date.now() - startedAt;

      const ports = getNimbusPorts();
      const ours = new Set([
        getRpcPort(),
        getAuthRpcPort(),
        ports.p2p,
        ports.quic,
        ports.rest,
        ports.keymanager,
      ]);
      const listeners = (await listListeners()).filter((l) => ours.has(l.port));
      results.listeners = listeners;
      const exposed = listeners.filter((l) => !isLoopback(l.address));
      for (const port of [ports.rest, ports.keymanager, getAuthRpcPort()]) {
        expect(listeners.some((l) => l.port === port)).toBe(true);
        expect(exposed.some((l) => l.port === port)).toBe(false);
      }
      expect(exposed.some((l) => l.port === getRpcPort())).toBe(false);

      const keystores = `http://127.0.0.1:${ports.keymanager}/eth/v1/keystores`;
      const token = await readFile(files.keymanagerTokenPath, "utf8");
      expect((await fetch(keystores)).status).toBe(401);
      const authorized = await fetch(keystores, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(authorized.status).toBe(200);

      const order: string[] = [];
      const stopAt = Date.now();
      await stopFullNode({
        nimbus: {
          ...stack.nimbus,
          stop: async () => {
            await stack.nimbus.stop();
            order.push("nimbus");
            results.nimbusStopMs = Date.now() - stopAt;
          },
        },
        stopGeth: async () => {
          order.push("geth");
          await stack.stopGeth();
        },
      });
      await saveLog("nimbus-main.log", stack.nimbusLines);
      await saveLog("geth-main.log", stack.gethLines);

      expect(order).toEqual(["nimbus", "geth"]);
      expect(results.nimbusStopMs).toBeLessThan(NIMBUS_GRACEFUL_TIMEOUT_MS);
      expect(stack.nimbusLines.join("\n")).toContain(NIMBUS_STOPPING_LINE);
      expect(stack.nimbusLines.join("\n")).toContain(NIMBUS_STOPPED_LINE);
      expect(stack.gethLines.join("\n")).toContain(GETH_INTERRUPT_LINE);
      expect(stack.gethLines.join("\n")).toContain(GETH_STOPPED_LINE);
    },
    SCENARIO_TIMEOUT_MS,
  );

  // The control for the CTRL_C stop above (supervised on Windows): the same
  // Nimbus on its own console, sent CTRL_BREAK as geth is, exits uncleanly.
  it.runIf(IS_WINDOWS)(
    "Windows control: CTRL_BREAK does not stop Nimbus cleanly",
    async () => {
      await resolveGethPorts();
      await resolveNimbusPorts();
      const lines: string[] = [];
      // windowsHide gives the console app a hidden console of its own.
      const nimbus = spawn(nimbusBinary, nimbusArgs(), {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      collectLines(nimbus, lines, () => undefined);
      const health = `http://127.0.0.1:${getNimbusPorts().rest}/eth/v1/node/health`;
      await waitUntilAsync(async () => {
        const answer = await fetch(health).catch(() => null);
        return answer !== null;
      }, NIMBUS_READY_TIMEOUT_MS);

      await execFileAsync(SUPERVISOR, ["interrupt", String(nimbus.pid)], {
        windowsHide: true,
      });
      const isGone = await waitUntil(
        () => nimbus.exitCode !== null,
        NIMBUS_GRACEFUL_TIMEOUT_MS,
      ).then(
        () => true,
        () => false,
      );
      if (!isGone) nimbus.kill();
      await saveLog("nimbus-ctrl-break.log", lines);

      results.ctrlBreak = { isGone, exitCode: nimbus.exitCode };
      expect(lines.join("\n")).not.toContain(NIMBUS_STOPPED_LINE);
    },
    SCENARIO_TIMEOUT_MS,
  );

  it(
    "stops Nimbus first, then geth, after the app died",
    async () => {
      await resolveGethPorts();
      await resolveNimbusPorts();
      const p2p = await findAvailableP2pPort(30303, [getNimbusPorts().p2p]);
      const plan: ParentChild[] = [
        { client: "geth", args: gethArgs(p2p), binary: gethBinary },
        { client: "nimbus", args: nimbusArgs(), binary: nimbusBinary },
      ].map(({ client, args, binary }) => {
        const launch = nodeLaunchCommand({
          child: client as "geth" | "nimbus",
          binaryPath: binary,
          childArgs: args,
          platform: process.platform,
          graceMs: NIMBUS_GRACEFUL_TIMEOUT_MS,
          readyWaitMs: 0,
          supervisor: SUPERVISOR,
        });
        return {
          file: launch.file,
          args: launch.args,
          isSupervised: launch.isSupervised,
          pidFile: pidFilePath(client as "geth" | "nimbus", NODE_ROOT),
          logFile: join(EVIDENCE_DIR, `${client}-orphan.log`),
        };
      });
      const parent = spawn(
        process.execPath,
        ["-e", FAKE_PARENT, JSON.stringify(plan)],
        { stdio: "ignore", windowsHide: true },
      );
      await waitHealthy();
      const pids = await Promise.all(
        plan.map(async (c) => Number(await readFile(c.pidFile, "utf8"))),
      );
      parent.kill("SIGKILL");
      await waitUntil(() => parent.signalCode !== null, PARENT_EXIT_MS);

      const order: string[] = [];
      const targets: OrphanTarget[] = (["nimbus", "geth"] as const).map(
        (client) => ({
          client,
          root: NODE_ROOT,
          gracefulTimeoutMs: NIMBUS_GRACEFUL_TIMEOUT_MS,
          supervisor: IS_WINDOWS ? SUPERVISOR : undefined,
        }),
      );
      await stopNodeOrphans(targets, async (target) => {
        order.push(target.client);
        return stopOrphanedNode(target);
      });

      const nimbusLog = await readFile(plan[1].logFile, "utf8");
      const gethLog = await readFile(plan[0].logFile, "utf8");
      results.orphanOrder = order;
      expect(order).toEqual(["nimbus", "geth"]);
      expect(pids.some(isAlive)).toBe(false);
      expect(nimbusLog).toContain(NIMBUS_STOPPED_LINE);
      expect(gethLog).toContain(GETH_STOPPED_LINE);
    },
    SCENARIO_TIMEOUT_MS,
  );
});
