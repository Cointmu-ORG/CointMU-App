import type { NodeStartupSteps } from "../geth/process/nodeStartup";
import { startExplorerIndex } from "../explorerIndex/explorerIndexService";
import { reportGatewayChainFailure } from "../diagnostics/gatewayReporting";
import { broadcastGatewayStatus } from "../ipc/gatewayIpc";
import { getActiveProfile } from "./activeNetwork";
import { getDevnetConfig } from "./devnetConfig";
import {
  routedEndpoints,
  startGatewayService,
  type GatewayService,
} from "./gatewayService";

export interface LightStartupDeps {
  /** Stops a geth a 1.x version left running (design 1.5, row D). */
  readonly stopOrphan: () => Promise<void>;
  /** The gateway service's first probe round. */
  readonly firstRound: Promise<void>;
}

/**
 * Light-mode startup: no genesis init, IPC endpoint, supervisor or geth
 * spawn. The gate opens after the first endpoint probe (design 1.5). A dev
 * devnet run also starts the explorer index on its env RPC; elsewhere it
 * waits for phase 6, because the index worker cannot use the pinned gateway
 * session.
 * @param deps - The orphan stop and the first probe round.
 * @returns The steps for runNodeStartup.
 */
export function lightStartupSteps(deps: LightStartupDeps): NodeStartupSteps {
  return {
    stopOrphan: deps.stopOrphan,
    prepareIpc: () => Promise.resolve(),
    spawn: async () => {
      await deps.firstRound;
      if (getDevnetConfig() !== null) startExplorerIndex();
    },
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
