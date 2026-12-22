import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { app } from "electron";
import { NodeBlockReason, type UnsupportedForkInfo } from "../../bridge/types";
import { nimbusLog } from "../diagnostics/logging";
import { getBootnodeConfig } from "../geth/bootnode/bootnodeWatcher";
import { ensureNodeRecovery } from "../geth/recovery/nodeRecovery";
import {
  killGethProcess,
  spawnGethProcess,
  whenGethReady,
} from "../geth/process/gethProcess";
import { prepareGethIpcEndpoint } from "../geth/process/ipcEndpointLifecycle";
import { ensureGethGenesis } from "../geth/process/gethGenesis";
import { gethDataDir, nodeRoot } from "../geth/process/networkConfig";
import {
  resolveNodeLaunch,
  resolveSupervisorPath,
} from "../geth/process/nodeLaunch";
import {
  getAuthRpcPort,
  getNimbusPorts,
  resolveNimbusPorts,
} from "../geth/process/ports";
import { getActiveProfile } from "../network/activeNetwork";
import { checkedPair } from "../network/finalizedCrossCheck";
import { getBeaconData, GatewayUnreachableError } from "../network/gatewayHttp";
import { PROBE_TIMEOUT_MS } from "../network/gatewayProbe";
import { getGatewaySelector } from "../network/gatewayRpc";
import { NODE_PINS } from "../nodeBinaries/pins";
import { buildNimbusArgs, type NimbusCheckpoint } from "../nimbus/nimbusArgs";
import { nimbusBootstrapEnrs } from "../nimbus/nimbusBootnodes";
import { createKeymanagerClient } from "../nimbus/keymanagerClient";
import { type NimbusHandle, spawnNimbus } from "../nimbus/nimbusProcess";
import { waitForNimbusHealth } from "../nimbus/nimbusReadiness";
import { superviseNimbus } from "../nimbus/nimbusSupervision";
import { ensureNodeBinary, nodeBinRoot } from "../nodeBinaries";
import type { AppStore } from "../store/appStore";
import { appKeyGuardChecks } from "../validatorKeys/appKeyGuard";
import { appKeyVault } from "../validatorKeys/appKeyVault";
import { holdKeysForOrphan } from "../validatorKeys/keyGuard";
import { currentEpoch } from "../validatorKeys/importKey";
import {
  holdForeignKeys,
  type KeyLoadDeps,
  spawnWithKey,
} from "../validatorKeys/startGuard";
import { stopNodeOrphansAtStart } from "../network/lightSession";
import { isNimbusDbEmpty, readAgreedCheckpoint } from "./checkpoint";
import { CHECKPOINT_PATHS, startCheckpointProxy } from "./checkpointProxy";
import {
  firstUnsupportedFork,
  type ForkScheduleEntry,
  parseForkSchedule,
} from "./forkSchedule";
import { checkFullModePreflight } from "./fullModePreflight";
import {
  fullStartupSteps,
  NIMBUS_READY_TIMEOUT_MS,
  type FullStartupDeps,
} from "./fullStartup";
import {
  resetFullStop,
  stopCheckForRun,
  stopFullNodeNow,
  trackNimbus,
  whenFullStopped,
} from "./fullStop";
import { FULL_START_STOPPED, type FullStartOutcome } from "./nodeModeSwitch";
import { nodeFilePaths, prepareNodeFiles } from "./nodeFiles";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const LOCALHOST_ADDR = "127.0.0.1";
const FORK_SCHEDULE_ROUTE = "/eth/v1/config/fork_schedule";

const execFileAsync = promisify(execFile);

/**
 * @param profileId - The network profile's id.
 * @returns The profile's pinned chain config as shipped (extraResources),
 *   or in the source tree during development.
 */
function chainConfigSourceDir(profileId: string): string {
  const base = app.isPackaged
    ? join(process.resourcesPath, "chain-config")
    : join(app.getAppPath(), "src", "main", "network", "chain-config");
  return join(base, profileId);
}

/** R6: the wallet selected at start; none leaves the option out. */
function feeRecipient(store: AppStore): string | null {
  const address: unknown = store.get("activeWalletAddress");
  return typeof address === "string" && ADDRESS.test(address) ? address : null;
}

/** The active network's epoch; the preflight refuses one without chain params. */
function epochNow(): number {
  const params = getActiveProfile().chainParams;
  return params === null ? 0 : currentEpoch(params, Date.now());
}

/** How a start may get a missing binary: the switch asked first, launch and Retry never download. */
export interface FullStartOptions {
  readonly confirmDownload: (sizeBytes: number) => Promise<boolean>;
  /** Hears the block reason of a refused or failed start. */
  readonly onBlock?: (reason: NodeBlockReason) => void;
}

/** Launch and Retry: a missing binary fails the start; the switch downloads. */
export const NO_DOWNLOAD: FullStartOptions = {
  confirmDownload: async () => false,
};

async function prepareFiles(
  store: AppStore,
  confirmDownload: FullStartOptions["confirmDownload"],
): Promise<void> {
  const binRoot = nodeBinRoot(app.getPath("userData"));
  const gethPath = await ensureNodeBinary("geth", { binRoot, confirmDownload });
  await ensureNodeBinary("nimbus", { binRoot, confirmDownload });
  const profile = getActiveProfile();
  const files = await prepareNodeFiles(
    nodeRoot(),
    profile,
    chainConfigSourceDir(profile.id),
  );
  await prepareGethIpcEndpoint(store);
  await resolveNimbusPorts();
  await ensureGethGenesis({
    binaryPath: gethPath,
    dataDir: gethDataDir(),
    genesisPath: files.genesisJsonPath,
    run: async (file, args) => {
      await execFileAsync(file, [...args], { windowsHide: true });
    },
  });
}

async function startNimbus(
  store: AppStore,
  enrs: readonly string[],
  checkpoint: NimbusCheckpoint | null,
): Promise<NimbusHandle | null> {
  const files = nodeFilePaths(nodeRoot(), getActiveProfile().id);
  const wallet = feeRecipient(store);
  const keyLoad: KeyLoadDeps = {
    vault: appKeyVault(store),
    epoch: epochNow(),
    api: createKeymanagerClient({
      port: () => getNimbusPorts().keymanager,
      tokenPath: files.keymanagerTokenPath,
      fetch,
    }),
    feeRecipient: wallet,
    sleep,
    ...appKeyGuardChecks(),
  };
  const { handle, loaded } = await spawnWithKey(keyLoad, () =>
    spawnNimbus({
      args: buildNimbusArgs({
        files,
        authRpcPort: getAuthRpcPort(),
        ports: getNimbusPorts(),
        bootstrapEnrs: enrs,
        feeRecipient: wallet,
        checkpoint,
      }),
      nodeRoot: nodeRoot(),
      resolveLaunch: () => resolveNodeLaunch("nimbus"),
      spawn,
      platform: process.platform,
      supervisor: resolveSupervisorPath(),
      onLine: (line) => nimbusLog.info(line),
    }),
  );
  // Tracked before it is ready, so a quit during the start stops it first.
  trackNimbus(handle);
  loaded.catch((err: unknown) => {
    console.error("[validator:load] Key load check failed:", err);
  });
  return handle;
}

function blockWith(
  store: AppStore,
  onBlock: FullStartOptions["onBlock"],
): (reason: NodeBlockReason, fork?: UnsupportedForkInfo) => void {
  return (reason, fork) => {
    onBlock?.(reason);
    ensureNodeRecovery(store).blockStart(reason, fork);
  };
}

/** R17: no gateway or an odd answer leaves the pinned config to decide. */
async function readGatewayForkSchedule(): Promise<
  readonly ForkScheduleEntry[] | null
> {
  // Minor 7: never the local node, which may be the Nimbus that is restarting.
  const pair = await getGatewaySelector()?.beaconGatewayPair();
  const endpoint = pair?.primary;
  if (!endpoint) return null;
  try {
    const data = await getBeaconData(
      endpoint,
      FORK_SCHEDULE_ROUTE,
      PROBE_TIMEOUT_MS,
    );
    return parseForkSchedule(data);
  } catch (err) {
    if (err instanceof GatewayUnreachableError) return null;
    throw err;
  }
}

async function checkForks(): Promise<UnsupportedForkInfo | null> {
  const profile = getActiveProfile();
  // The preflight already refused a profile without chain params.
  if (profile.chainParams === null) return null;
  const configYaml = await readFile(
    join(chainConfigSourceDir(profile.id), "config.yaml"),
    "utf8",
  );
  return firstUnsupportedFork({
    configYaml,
    pins: NODE_PINS,
    gatewaySchedule: await readGatewayForkSchedule(),
    params: profile.chainParams,
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function supervise(
  run: {
    readonly store: AppStore;
    readonly enrs: readonly string[];
    readonly isStopped: () => boolean;
  },
  first: NimbusHandle,
): void {
  const { store, enrs } = run;
  superviseNimbus({
    first,
    nodeRoot: nodeRoot(),
    // A restart follows a ready Nimbus, whose database exists (R13).
    start: () => startNimbus(store, enrs, null),
    rescanPorts: resolveNimbusPorts,
    store,
    sleep,
    now: Date.now,
    isStopping: run.isStopped,
    onHandle: trackNimbus,
    onGiveUp: (cause) => {
      console.error("[nimbus:exit] Full mode paused:", cause);
      trackNimbus(null);
      blockWith(store, undefined)(NodeBlockReason.NIMBUS_CRASHED);
    },
  });
}

/**
 * The real full-mode start steps (doc 2.3) for fullStartupSteps. Building
 * them starts nothing: Settings and the switch use the checks alone.
 * @param store - The settings store.
 * @param options - Download consent and the block listener.
 * @returns The deps.
 */
export function createFullStartupDeps(
  store: AppStore,
  options: FullStartOptions = NO_DOWNLOAD,
): FullStartupDeps {
  let enrs: readonly string[] = [];
  // This start's own check: a newer start ends its steps and restarts too.
  const isStopped = stopCheckForRun();
  return {
    stopOrphans: () => stopNodeOrphansAtStart(store),
    preflight: async () => {
      const profile = getActiveProfile();
      if (profile.chainParams !== null) {
        const yaml = await readFile(
          join(chainConfigSourceDir(profile.id), "boot_enr.yaml"),
          "utf8",
        );
        enrs = nimbusBootstrapEnrs(
          yaml,
          import.meta.env.MAIN_VITE_BOOTNODE_ENR,
        );
      }
      return checkFullModePreflight({
        profile,
        gethEnodes: getBootnodeConfig(store).enodes,
        nimbusEnrs: enrs,
      });
    },
    prepare: () => prepareFiles(store, options.confirmDownload),
    spawnGeth: () => spawnGethProcess(store),
    waitGethReady: whenGethReady,
    stopGeth: killGethProcess,
    guardKeys: async () => {
      await holdForeignKeys(appKeyVault(store), epochNow());
    },
    holdKeysForOrphan: () => holdKeysForOrphan(appKeyVault(store)),
    startNimbus: (checkpoint) => startNimbus(store, enrs, checkpoint),
    waitNimbusReady: () =>
      waitForNimbusHealth({
        url: `http://${LOCALHOST_ADDR}:${getNimbusPorts().rest}`,
        timeoutMs: NIMBUS_READY_TIMEOUT_MS,
        fetch,
        sleep,
        now: Date.now,
      }),
    onNimbusStarted: (handle) => supervise({ store, enrs, isStopped }, handle),
    block: blockWith(store, options.onBlock),
    checkForks,
    isStopping: isStopped,
    isNimbusDbEmpty: () =>
      isNimbusDbEmpty(
        nodeFilePaths(nodeRoot(), getActiveProfile().id).nimbusDataDir,
      ),
    readAgreedCheckpoint: async () =>
      readAgreedCheckpoint(
        checkedPair((await getGatewaySelector()?.beaconGatewayPair()) ?? null),
        {
          sleep,
          // The preflight refused a profile without chain params already.
          slotMs: getActiveProfile().chainParams?.slotDurationMs ?? 0,
        },
      ),
    openCheckpointProxy: (gateway) =>
      startCheckpointProxy({
        fetch: (path, init) =>
          gateway.fetch(`${gateway.beaconUrl}${String(path)}`, init),
        allowedPaths: CHECKPOINT_PATHS,
      }),
  };
}

let fullStackStarts = 0;

/** @returns True while startFullStack runs (a switch, Retry or restart). */
export function isFullStackStarting(): boolean {
  return fullStackStarts > 0;
}

/**
 * Starts the full stack without the launch gate, after any full stop still
 * running (a switch back from light).
 * @param store - The settings store.
 * @param options - Download consent and the block listener.
 * @returns null once Nimbus is ready, FULL_START_STOPPED when a stop ended
 *   the start, else the reason the start blocked.
 */
export async function startFullStack(
  store: AppStore,
  options: FullStartOptions,
): Promise<FullStartOutcome> {
  fullStackStarts += 1;
  try {
    await whenFullStopped();
    resetFullStop();
    const isStopped = stopCheckForRun();
    let reason: NodeBlockReason | null = null;
    const steps = fullStartupSteps(
      createFullStartupDeps(store, {
        ...options,
        onBlock: (blocked) => {
          reason = blocked;
          options.onBlock?.(blocked);
        },
      }),
    );
    await steps.stopOrphan();
    await steps.prepareIpc();
    await steps.spawn();
    await steps.spawnNimbus();
    // A step that a stop ended blocks with no reason (fullStartupSteps).
    return reason === null && isStopped() ? FULL_START_STOPPED : reason;
  } finally {
    fullStackStarts -= 1;
  }
}

/**
 * Retry or a settings restart in full mode: the full stop, then the whole
 * start sequence again, without the launch gate.
 * @param store - The settings store.
 */
export async function restartFullNode(store: AppStore): Promise<void> {
  await stopFullNodeNow(killGethProcess);
  await startFullStack(store, NO_DOWNLOAD);
}
