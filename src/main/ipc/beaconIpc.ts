import { ipcMain } from "electron";
import { BEACON_CHANNELS } from "../../bridge/ipc-channels";
import { createActiveValidatorCounter } from "../beacon/activeValidatorCounter";
import type { BeaconClient } from "../beacon/beaconClient";

/** Cap on ids per query; the devnet has 64 validators. */
export const MAX_VALIDATOR_IDS = 1024;
const STATE_OR_BLOCK_ID =
  /^(head|genesis|finalized|justified|[0-9]+|0x[0-9a-fA-F]{64})$/;
const VALIDATOR_INDEX = /^[0-9]+$/;
const VALIDATOR_INDEX_OR_PUBKEY = /^([0-9]+|0x[0-9a-fA-F]{96})$/;

type BeaconChannel = (typeof BEACON_CHANNELS)[keyof typeof BEACON_CHANNELS];
type BeaconHandler = (...args: unknown[]) => Promise<unknown>;

/**
 * @throws {TypeError} When value is not a non-negative safe integer.
 */
export function parseEpoch(value: unknown): number {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  throw new TypeError("beacon: invalid epoch");
}

/**
 * @returns A state or block id: head, genesis, finalized, justified, a slot or a root.
 * @throws {TypeError} For anything else, so no other path reaches the node.
 */
export function parseStateId(value: unknown): string {
  if (typeof value === "string" && STATE_OR_BLOCK_ID.test(value)) return value;
  throw new TypeError("beacon: invalid state or block id");
}

function parseIdList(value: unknown, pattern: RegExp): string[] {
  const isValid =
    Array.isArray(value) &&
    value.length <= MAX_VALIDATOR_IDS &&
    value.every((id) => typeof id === "string" && pattern.test(id));
  if (!isValid) throw new TypeError("beacon: invalid validator ids");
  return [...value];
}

/** @throws {TypeError} Unless value lists decimal validator indices only. */
export function parseValidatorIndices(value: unknown): string[] {
  return parseIdList(value, VALIDATOR_INDEX);
}

/** @throws {TypeError} Unless value lists validator indices or 0x pubkeys. */
export function parseValidatorIds(value: unknown): string[] {
  return parseIdList(value, VALIDATOR_INDEX_OR_PUBKEY);
}

/**
 * Maps every beacon channel to a handler that checks the renderer's
 * arguments before the client builds a URL from them.
 * @param client - The gateway-routed beacon client.
 * @returns One handler per BEACON_CHANNELS entry.
 */
export function beaconHandlers(
  client: BeaconClient,
): Record<BeaconChannel, BeaconHandler> {
  const countActiveValidators = createActiveValidatorCounter({
    client,
    now: Date.now,
    warn: console.warn,
  });
  return {
    // No arguments: the renderer cannot steer which list main reads.
    [BEACON_CHANNELS.ACTIVE_VALIDATOR_COUNT]: () => countActiveValidators(),
    [BEACON_CHANNELS.SLOT_DURATION_MS]: () => client.slotDurationMs(),
    [BEACON_CHANNELS.CHAIN_SPEC]: () => client.chainSpec(),
    [BEACON_CHANNELS.CHAIN_HEAD]: () => client.chainHead(),
    [BEACON_CHANNELS.VALIDATORS]: async (stateId, ids) =>
      client.validators(parseStateId(stateId), parseValidatorIds(ids)),
    [BEACON_CHANNELS.VALIDATOR_BALANCES]: async (stateId, ids) =>
      client.validatorBalances(parseStateId(stateId), parseValidatorIds(ids)),
    [BEACON_CHANNELS.LIVENESS]: async (epoch, indices) =>
      client.liveness(parseEpoch(epoch), parseValidatorIndices(indices)),
    [BEACON_CHANNELS.ATTESTATION_REWARDS]: async (epoch, ids) =>
      client.attestationRewards(parseEpoch(epoch), parseValidatorIds(ids)),
    [BEACON_CHANNELS.SYNC_COMMITTEE_REWARDS]: async (blockId, ids) =>
      client.syncCommitteeRewards(
        parseStateId(blockId),
        parseValidatorIds(ids),
      ),
    [BEACON_CHANNELS.ATTESTER_DUTIES]: async (epoch, indices) =>
      client.attesterDuties(parseEpoch(epoch), parseValidatorIndices(indices)),
    [BEACON_CHANNELS.SYNC_DUTIES]: async (epoch, indices) =>
      client.syncDuties(parseEpoch(epoch), parseValidatorIndices(indices)),
    [BEACON_CHANNELS.PROPOSER_DUTIES]: async (epoch) =>
      client.proposerDuties(parseEpoch(epoch)),
  };
}

/**
 * Registers the read-only beacon queries in every profile; the renderer
 * never fetches the beacon node itself.
 * @param client - The gateway-routed beacon client.
 */
export function registerBeaconHandlers(client: BeaconClient): void {
  for (const [channel, handle] of Object.entries(beaconHandlers(client))) {
    ipcMain.handle(channel, (_event, ...args: unknown[]) => handle(...args));
  }
}
