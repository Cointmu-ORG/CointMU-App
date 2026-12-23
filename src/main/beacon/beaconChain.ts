import type { BeaconChainHead, BeaconChainSpec } from "../../bridge/beacon";
import { BeaconError, slotDurationFromSpec } from "./beaconErrors";
import type { Shape } from "./beaconShape";

const DECIMAL = /^[0-9]+$/;

export const HEADER_PATH = "/eth/v1/beacon/headers/head";
export const FINALITY_PATH = "/eth/v1/beacon/states/head/finality_checkpoints";
export const SYNCING_PATH = "/eth/v1/node/syncing";

export const HEADER: Shape = { header: { message: { slot: "string" } } };
const CHECKPOINT: Shape = { epoch: "string" };
export const FINALITY: Shape = {
  current_justified: CHECKPOINT,
  finalized: CHECKPOINT,
};
export const SYNCING: Shape = {
  head_slot: "string",
  sync_distance: "string",
  is_syncing: "boolean",
};

interface HeaderData {
  readonly header: { readonly message: { readonly slot: string } };
}
interface FinalityData {
  readonly current_justified: { readonly epoch: string };
  readonly finalized: { readonly epoch: string };
}
interface SyncingData {
  readonly sync_distance: string;
  readonly is_syncing: boolean;
  readonly is_optimistic?: unknown;
  readonly el_offline?: unknown;
}
export interface ChainHeadParts {
  readonly header: HeaderData;
  readonly finality: FinalityData;
  readonly syncing: SyncingData;
}

/**
 * @param name - The field, for the error message.
 * @param value - A decimal string from the beacon API.
 * @returns It as a number.
 * @throws {BeaconError} When it is not a decimal safe integer.
 */
function toCount(name: string, value: string): number {
  const parsed = Number(value);
  if (!DECIMAL.test(value) || !Number.isSafeInteger(parsed)) {
    throw new BeaconError(`beacon ${name} is not a count`);
  }
  return parsed;
}

/**
 * @param spec - The `data` of /eth/v1/config/spec.
 * @returns The constants the staking view needs.
 * @throws {BeaconError} When one is missing or not a decimal number.
 */
export function chainSpecFrom(spec: Record<string, unknown>): BeaconChainSpec {
  const countOf = (name: string): number => {
    const value = spec[name];
    if (typeof value === "string") return toCount(name, value);
    throw new BeaconError(`beacon spec has no ${name}`);
  };
  return {
    slotDurationMs: slotDurationFromSpec(spec),
    slotsPerEpoch: countOf("SLOTS_PER_EPOCH"),
    ejectionBalanceGwei: String(countOf("EJECTION_BALANCE")),
    shardCommitteePeriod: countOf("SHARD_COMMITTEE_PERIOD"),
    minWithdrawabilityDelay: countOf("MIN_VALIDATOR_WITHDRAWABILITY_DELAY"),
  };
}

/**
 * Joins the head header, the head state's finality checkpoints and the
 * node's sync state. Older nodes may omit is_optimistic and el_offline;
 * those then read as false.
 * @throws {BeaconError} When a slot, epoch or distance is not a count.
 */
export function chainHeadFrom(parts: ChainHeadParts): BeaconChainHead {
  const { header, finality, syncing } = parts;
  return {
    headSlot: toCount("head slot", header.header.message.slot),
    finalizedEpoch: toCount("finalized epoch", finality.finalized.epoch),
    justifiedEpoch: toCount(
      "justified epoch",
      finality.current_justified.epoch,
    ),
    isSyncing: syncing.is_syncing,
    isOptimistic: syncing.is_optimistic === true,
    isElOffline: syncing.el_offline === true,
    syncDistance: toCount("sync distance", syncing.sync_distance),
  };
}
