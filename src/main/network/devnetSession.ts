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

/**
 * Devnet startup: no orphan stop, genesis init, IPC endpoint, supervisor or
 * geth spawn. A dev run also starts the explorer index on its env RPC; a QA
 * build does not until phase 6, because the index worker cannot use the
 * pinned gateway session.
 */
export const DEVNET_STARTUP_STEPS: NodeStartupSteps = {
  stopOrphan: () => Promise.resolve(),
  initGenesis: () => Promise.resolve(),
  prepareIpc: () => Promise.resolve(),
  spawn: () => {
    if (getDevnetConfig() !== null) startExplorerIndex();
    return Promise.resolve();
  },
};

/**
 * Starts the devnet session's endpoint selector (design 1.2) and sends its
 * status to the windows. A gateway on another chain is never used: the
 * selector checks the chain on every connect, the banner says why, and
 * telemetry gets the endpoint id. Replaces the 1.x exit on a wrong chain.
 * @returns The running service.
 */
export function startDevnetGateways(): GatewayService {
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
