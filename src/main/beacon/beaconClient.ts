import type {
  BeaconAttestationRewards,
  BeaconAttesterDuty,
  BeaconBalance,
  BeaconLiveness,
  BeaconProposerDuty,
  BeaconSyncCommitteeReward,
  BeaconSyncDuty,
  BeaconValidator,
} from "../../bridge/beacon";
import { isRecord, matchesShape, type Shape } from "./beaconShape";
import { BeaconError, slotDurationFromSpec } from "./beaconErrors";
import {
  FINALITY,
  FINALITY_PATH,
  HEADER,
  HEADER_PATH,
  SYNCING,
  SYNCING_PATH,
  chainHeadFrom,
  chainSpecFrom,
  type ChainHeadParts,
} from "./beaconChain";

export { BeaconError, slotDurationFromSpec } from "./beaconErrors";

export const BEACON_TIMEOUT_MS = 10_000;
const NOT_FOUND = 404;
const SPEC_PATH = "/eth/v1/config/spec";

const REWARD_PARTS = {
  head: "string",
  target: "string",
  source: "string",
} as const satisfies Shape;
const VALIDATOR: Shape = {
  index: "string",
  balance: "string",
  status: "string",
  validator: {
    pubkey: "string",
    effective_balance: "string",
    slashed: "boolean",
    activation_epoch: "string",
    exit_epoch: "string",
    withdrawable_epoch: "string",
    withdrawal_credentials: "string",
  },
};
const BALANCE: Shape = { index: "string", balance: "string" };
const LIVENESS: Shape = { index: "string", is_live: "boolean" };
const ATTESTATION_REWARDS: Shape = {
  ideal_rewards: [{ ...REWARD_PARTS, effective_balance: "string" }],
  total_rewards: [{ ...REWARD_PARTS, validator_index: "string" }],
};
const SYNC_REWARD: Shape = { validator_index: "string", reward: "string" };
const ATTESTER_DUTY: Shape = {
  pubkey: "string",
  validator_index: "string",
  committee_index: "string",
  committee_length: "string",
  committees_at_slot: "string",
  validator_committee_index: "string",
  slot: "string",
};
const SYNC_DUTY: Shape = {
  pubkey: "string",
  validator_index: "string",
  validator_sync_committee_indices: ["string"],
};
const PROPOSER_DUTY: Shape = {
  pubkey: "string",
  validator_index: "string",
  slot: "string",
};

type FetchFn = typeof fetch;

interface BeaconRequest {
  readonly path: string;
  /** JSON body for a POST read; absent for a GET. */
  readonly body?: unknown;
  readonly shape: Shape;
}

/**
 * Sends one read request and returns its `data` once it matches the shape.
 * @throws {BeaconError} On a transport error, a timeout, a non-2xx status,
 *   a body that is not JSON, or a `data` that does not match.
 */
async function readData<T>(
  fetchFn: FetchFn,
  baseUrl: string,
  request: BeaconRequest,
): Promise<T> {
  const { path, body, shape } = request;
  const init: RequestInit =
    body === undefined
      ? { method: "GET" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        };
  let response: Response;
  try {
    response = await fetchFn(`${baseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(BEACON_TIMEOUT_MS),
    });
  } catch (err) {
    throw new BeaconError(`beacon ${path} unreachable: ${String(err)}`);
  }
  if (!response.ok) {
    throw new BeaconError(
      `beacon ${path} answered HTTP ${response.status}`,
      response.status,
    );
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new BeaconError(`beacon ${path} answered with no JSON`);
  }
  if (!isRecord(json) || !matchesShape(json.data, shape)) {
    throw new BeaconError(`beacon ${path} answered an unexpected shape`);
  }
  // Safe: matchesShape checked every field that T declares.
  return json.data as T;
}

/**
 * Read-only beacon API client. Callers pass path parameters
 * already checked (beaconIpc.ts); every request has BEACON_TIMEOUT_MS.
 * @param baseUrl - Prefixed to each path; "" when fetchFn routes it.
 * @param fetchFn - The fetch to use; tests pass a fake.
 * @returns One method per supported read.
 */
export function createBeaconClient(baseUrl: string, fetchFn: FetchFn = fetch) {
  const read = <T>(request: BeaconRequest): Promise<T> =>
    readData<T>(fetchFn, baseUrl, request);
  const states = (stateId: string, leaf: string): string =>
    `/eth/v1/beacon/states/${stateId}/${leaf}`;
  return {
    slotDurationMs: async (): Promise<number> =>
      slotDurationFromSpec(
        await read<Record<string, unknown>>({ path: SPEC_PATH, shape: {} }),
      ),
    chainSpec: async () =>
      chainSpecFrom(
        await read<Record<string, unknown>>({ path: SPEC_PATH, shape: {} }),
      ),
    chainHead: async () => {
      const [header, finality, syncing] = await Promise.all([
        read<ChainHeadParts["header"]>({ path: HEADER_PATH, shape: HEADER }),
        read<ChainHeadParts["finality"]>({
          path: FINALITY_PATH,
          shape: FINALITY,
        }),
        read<ChainHeadParts["syncing"]>({ path: SYNCING_PATH, shape: SYNCING }),
      ]);
      return chainHeadFrom({ header, finality, syncing });
    },
    validators: (stateId: string, ids: readonly string[]) =>
      read<BeaconValidator[]>({
        path: states(stateId, "validators"),
        body: { ids },
        shape: [VALIDATOR],
      }),
    validatorBalances: (stateId: string, ids: readonly string[]) =>
      read<BeaconBalance[]>({
        path: states(stateId, "validator_balances"),
        body: ids,
        shape: [BALANCE],
      }),
    liveness: (epoch: number, indices: readonly string[]) =>
      read<BeaconLiveness[]>({
        path: `/eth/v1/validator/liveness/${epoch}`,
        body: indices,
        shape: [LIVENESS],
      }),
    attestationRewards: (epoch: number, indices: readonly string[]) =>
      read<BeaconAttestationRewards>({
        path: `/eth/v1/beacon/rewards/attestations/${epoch}`,
        body: indices,
        shape: ATTESTATION_REWARDS,
      }),
    syncCommitteeRewards: (blockId: string, indices: readonly string[]) =>
      read<BeaconSyncCommitteeReward[]>({
        path: `/eth/v1/beacon/rewards/sync_committee/${blockId}`,
        body: indices,
        shape: [SYNC_REWARD],
      }),
    attesterDuties: (epoch: number, indices: readonly string[]) =>
      read<BeaconAttesterDuty[]>({
        path: `/eth/v1/validator/duties/attester/${epoch}`,
        body: indices,
        shape: [ATTESTER_DUTY],
      }),
    syncDuties: (epoch: number, indices: readonly string[]) =>
      read<BeaconSyncDuty[]>({
        path: `/eth/v1/validator/duties/sync/${epoch}`,
        body: indices,
        shape: [SYNC_DUTY],
      }),
    proposerDuties: (epoch: number) =>
      read<BeaconProposerDuty[]>({
        path: `/eth/v1/validator/duties/proposer/${epoch}`,
        shape: [PROPOSER_DUTY],
      }),
    /** @returns False when the slot has no block (the node answers 404). */
    blockExists: async (slot: number): Promise<boolean> => {
      try {
        await read({ path: `/eth/v1/beacon/headers/${slot}`, shape: HEADER });
        return true;
      } catch (err) {
        if (err instanceof BeaconError && err.httpStatus === NOT_FOUND) {
          return false;
        }
        throw err;
      }
    },
    // The whole list is read and checked here; only its length leaves main.
    activeValidatorCount: async (): Promise<number> =>
      (
        await read<BeaconValidator[]>({
          path: `${states("head", "validators")}?status=active`,
          shape: [VALIDATOR],
        })
      ).length,
  };
}

export type BeaconClient = ReturnType<typeof createBeaconClient>;
