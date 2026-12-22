import type { NodeStartupSteps } from "../geth/process/nodeStartup";
import { resolveSupervisorPath } from "../geth/process/nodeLaunch";
import { nodeRoot, resolveDataRoot } from "../geth/process/networkConfig";
import {
  GETH_GRACEFUL_TIMEOUT_MS,
  NIMBUS_GRACEFUL_TIMEOUT_MS,
  stopNodeOrphans,
} from "../geth/process/orphanedGeth";
import { startExplorerIndex } from "../explorerIndex/explorerIndexService";
import { recordOrphanRunEnd } from "../validatorKeys/keyGuard";
import type { KeyStore } from "../validatorKeys/keyRecord";
import { removeRecordedPassword } from "../validatorKeys/startGuard";
import { reportGatewayChainFailure } from "../diagnostics/gatewayReporting";
import { broadcastGatewayStatus } from "../ipc/gatewayIpc";
import { getActiveProfile } from "./activeNetwork";
import { getDevnetConfig } from "./devnetConfig";
import {
  routedEndpoints,
  startGatewayService,
  type GatewayService,
} from "./gatewayService";

/**
 * Stops every node client an earlier run left running (doc 2.3): a Nimbus
 * first, confirmed gone, then a 2.0 geth, then a geth a 1.x version left in
 * the 1.x data root (doc 1.5, row D). Each is found by PID file and command
 * line, and stopped by signal, or on Windows through node-supervisor.exe. No
 * client binary need exist.
 * @param store - The settings store, which names the key of this install.
 * @throws When an orphan is still running after the kill; the later ones
 *   are not touched.
 */
export async function stopNodeOrphansAtStart(store: KeyStore): Promise<void> {
  const supervisor = resolveSupervisorPath();
  const stopped = await stopNodeOrphans([
    {
      client: "nimbus",
      root: nodeRoot(),
      gracefulTimeoutMs: NIMBUS_GRACEFUL_TIMEOUT_MS,
      supervisor,
    },
    {
      client: "geth",
      root: nodeRoot(),
      gracefulTimeoutMs: GETH_GRACEFUL_TIMEOUT_MS,
      supervisor,
    },
    {
      client: "geth",
      root: resolveDataRoot(),
      gracefulTimeoutMs: GETH_GRACEFUL_TIMEOUT_MS,
      supervisor,
    },
  ]);
  if (stopped.some((target) => target.client === "nimbus")) {
    recordOrphanRunEnd(store, Date.now());
  }
  // A crash while Nimbus loaded its key left the keystore password (N8).
  await removeRecordedPassword(store, nodeRoot());
}

export interface LightStartupDeps {
  /** Stops the node clients earlier runs left (stopNodeOrphansAtStart). */
  readonly stopOrphan: () => Promise<void>;
  /** The gateway service's first probe round. */
  readonly firstRound: Promise<void>;
}

/**
 * Light-mode startup: no genesis init, IPC endpoint, supervisor or geth
 * spawn. The gate opens after the first endpoint probe (design 1.5), then
 * the explorer index starts on the gateways (design 4.4).
 * @param deps - The orphan stop and the first probe round.
 * @returns The steps for runNodeStartup.
 */
export function lightStartupSteps(deps: LightStartupDeps): NodeStartupSteps {
  return {
    stopOrphan: deps.stopOrphan,
    prepareIpc: () => Promise.resolve(),
    spawn: async () => {
      await deps.firstRound;
      startExplorerIndex();
    },
    spawnNimbus: () => Promise.resolve(),
  };
}

/**
 * Starts this run's endpoint selector (design 1.2) and sends its status to
 * the windows. A gateway on another chain is never used: the selector checks
 * the chain on every connect, the banner says why, and telemetry gets the
 * endpoint id.
 * @returns The running service.
 */
export function startGateways(): GatewayService {
  const profile = getActiveProfile();
  const service = startGatewayService({
    endpoints: routedEndpoints(profile, getDevnetConfig()),
    chainId: profile.chainId,
    chainParams: profile.chainParams,
    reportChainFailure: reportGatewayChainFailure,
  });
  broadcastGatewayStatus(service.selector);
  return service;
}
