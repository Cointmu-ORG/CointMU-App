/** The fork check with this install's profile, pins and gateways (doc 6). */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import type { UnsupportedForkInfo } from "../../bridge/types";
import { getActiveProfile } from "../network/activeNetwork";
import { getBeaconData, GatewayUnreachableError } from "../network/gatewayHttp";
import { PROBE_TIMEOUT_MS } from "../network/gatewayProbe";
import { getGatewaySelector } from "../network/gatewayRpc";
import { NODE_PINS } from "../nodeBinaries/pins";
import {
  firstUnsupportedFork,
  type ForkScheduleEntry,
  parseForkSchedule,
} from "./forkSchedule";

const FORK_SCHEDULE_ROUTE = "/eth/v1/config/fork_schedule";

export interface ForkCheck {
  /** The first fork a pinned client cannot run, or null. */
  readonly fork: UnsupportedForkInfo | null;
  /** False when the pinned config alone decided: no gateway gave a schedule. */
  readonly isGatewayChecked: boolean;
}

/**
 * @param profileId - The network profile's id.
 * @returns The profile's pinned chain config as shipped (extraResources),
 *   or in the source tree during development.
 */
export function chainConfigSourceDir(profileId: string): string {
  const base = app.isPackaged
    ? join(process.resourcesPath, "chain-config")
    : join(app.getAppPath(), "src", "main", "network", "chain-config");
  return join(base, profileId);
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

/** @returns The check of the active profile; a network without params passes. */
export async function checkForks(): Promise<ForkCheck> {
  const profile = getActiveProfile();
  // The preflight already refused full mode on a profile without chain params.
  if (profile.chainParams === null) {
    return { fork: null, isGatewayChecked: false };
  }
  const configYaml = await readFile(
    join(chainConfigSourceDir(profile.id), "config.yaml"),
    "utf8",
  );
  const gatewaySchedule = await readGatewayForkSchedule();
  const fork = firstUnsupportedFork({
    configYaml,
    pins: NODE_PINS,
    gatewaySchedule,
    params: profile.chainParams,
  });
  return { fork, isGatewayChecked: gatewaySchedule !== null };
}
