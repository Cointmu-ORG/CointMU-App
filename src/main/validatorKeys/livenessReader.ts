/**
 * The liveness check's reads over one beacon gateway (phase 14 L3), on the
 * shape-checked beacon client. Every answer is checked again for the key and
 * the index it was asked about; anything else throws, so the gateway counts
 * as not answered.
 */
import type { BeaconClient } from "../beacon/beaconClient";
import type { EndpointPair } from "../network/endpointSelector";
import { createBeaconClient } from "../beacon/beaconClient";
import type { LivenessReader, LivenessValidator } from "./livenessCheck";

export type LivenessClient = Pick<
  BeaconClient,
  | "chainHead"
  | "validators"
  | "attestationRewards"
  | "proposerDuties"
  | "blockExists"
  | "liveness"
>;

const COUNT = /^\d+$/;
const INTEGER = /^-?\d+$/;

function fail(id: string, what: string): never {
  throw new Error(`${id} answered ${what}`);
}

function count(id: string, value: string): number {
  return COUNT.test(value) ? Number(value) : fail(id, `a bad epoch ${value}`);
}

async function validatorOf(
  id: string,
  client: LivenessClient,
  pubkey: string,
): Promise<LivenessValidator | null> {
  const found = await client.validators("head", [pubkey]);
  if (found.length === 0) return null;
  const [entry] = found;
  if (found.length > 1 || entry.validator.pubkey.toLowerCase() !== pubkey) {
    return fail(id, "another validator");
  }
  return {
    index: entry.index,
    status: entry.status,
    activationEpoch: count(id, entry.validator.activation_epoch),
    exitEpoch: count(id, entry.validator.exit_epoch),
  };
}

async function sourceRewardOf(
  id: string,
  client: LivenessClient,
  epoch: number,
  index: string,
): Promise<bigint> {
  const { total_rewards: totals } = await client.attestationRewards(epoch, [
    index,
  ]);
  const source = totals.find((r) => r.validator_index === index)?.source;
  return source !== undefined && INTEGER.test(source)
    ? BigInt(source)
    : fail(id, `no reward for ${index}`);
}

/**
 * @param id - The gateway's id, for the log and the "live" answer.
 * @param client - A beacon client routed to that gateway only.
 * @returns The reads; a syncing or optimistic gateway does not answer.
 */
export function beaconLivenessReader(
  id: string,
  client: LivenessClient,
): LivenessReader {
  return {
    id,
    async finalizedEpoch() {
      const head = await client.chainHead();
      if (head.isSyncing || head.isOptimistic) fail(id, "while syncing");
      return head.finalizedEpoch;
    },
    validator: (pubkey) => validatorOf(id, client, pubkey.toLowerCase()),
    sourceReward: (epoch, index) => sourceRewardOf(id, client, epoch, index),
    async proposerSlots(epoch, index) {
      return (await client.proposerDuties(epoch))
        .filter((duty) => duty.validator_index === index)
        .map((duty) => count(id, duty.slot));
    },
    hasBlock: (slot) => client.blockExists(slot),
    async isLive(epoch, index) {
      const entry = (await client.liveness(epoch, [index])).find(
        (item) => item.index === index,
      );
      return entry?.is_live ?? fail(id, `no liveness for ${index}`);
    },
  };
}

/**
 * @param pair - The selector's beacon gateway pair, never the local node.
 * @returns A reader per gateway of the pair; none without a pair.
 */
export function gatewayLivenessReaders(
  pair: EndpointPair | null,
): readonly LivenessReader[] {
  const endpoints =
    pair === null
      ? []
      : [pair.primary, pair.secondary].filter((e) => e !== null);
  return endpoints.map((endpoint) =>
    beaconLivenessReader(
      endpoint.id,
      createBeaconClient(endpoint.beaconUrl, endpoint.fetch),
    ),
  );
}
