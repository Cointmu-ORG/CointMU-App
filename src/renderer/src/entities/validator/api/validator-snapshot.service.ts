import type {
  BeaconApi,
  BeaconChainHead,
  BeaconChainSpec,
} from "@bridge/beacon";
import {
  performanceOf,
  type EpochRewards,
  type ValidatorPerformance,
} from "../model/validator-performance";
import { toValidatorView, type ValidatorView } from "../model/validator-status";

/** Completed epochs whose attestation rewards are read per validator. */
export const REWARD_EPOCHS = 6;
/** Rewards of the epoch before last are final; the last one may still change. */
const NEWEST_FINAL_EPOCH_LAG = 2;
const ADDRESS_HEX_START = 26;
const ADDRESS_CREDENTIALS = /^0x0[12]/;

export interface StakingNetwork {
  readonly spec: BeaconChainSpec;
  readonly head: BeaconChainHead;
  readonly currentEpoch: number;
}

export interface ValidatorSnapshot {
  readonly view: ValidatorView;
  readonly performance: ValidatorPerformance;
  readonly activationEpoch: string;
  /** Where withdrawals go, for 0x01 and 0x02 credentials; else null. */
  readonly withdrawalAddress: string | null;
}

/** @returns window.api.beacon; only main's devnet handlers answer it. */
function beacon(): BeaconApi {
  return window.api.beacon;
}

/** Reads the chain constants and the head, finality and sync state. */
export async function fetchStakingNetwork(
  api: BeaconApi = beacon(),
): Promise<StakingNetwork> {
  const [spec, head] = await Promise.all([api.chainSpec(), api.chainHead()]);
  return {
    spec,
    head,
    currentEpoch: Math.floor(head.headSlot / spec.slotsPerEpoch),
  };
}

/** @returns The rewards of each epoch the node still serves; pruned epochs are left out. */
async function readRewards(
  api: BeaconApi,
  indices: readonly string[],
  currentEpoch: number,
): Promise<EpochRewards[]> {
  const newest = currentEpoch - NEWEST_FINAL_EPOCH_LAG;
  const epochs = Array.from(
    { length: REWARD_EPOCHS },
    (_, i) => newest - i,
  ).filter((epoch) => epoch >= 0);
  const settled = await Promise.allSettled(
    epochs.map(async (epoch) => ({
      epoch,
      rewards: await api.attestationRewards(epoch, indices),
    })),
  );
  return settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
}

/** @returns 0x-address from 0x01/0x02 credentials, else null. */
export function withdrawalAddressOf(credentials: string): string | null {
  if (!ADDRESS_CREDENTIALS.test(credentials)) return null;
  return `0x${credentials.slice(ADDRESS_HEX_START)}`;
}

/**
 * Reads the tracked validators at head, their liveness in the last epoch and
 * their attestation rewards over the last REWARD_EPOCHS completed epochs.
 * @param indices - Decimal validator indices.
 * @param network - From fetchStakingNetwork.
 * @returns One snapshot per validator the node knows, in index order.
 * @throws When the validator or liveness read fails.
 */
export async function fetchValidatorSnapshots(
  indices: readonly string[],
  network: StakingNetwork,
  api: BeaconApi = beacon(),
): Promise<ValidatorSnapshot[]> {
  if (indices.length === 0) return [];
  const lastEpoch = network.currentEpoch - 1;
  const [validators, liveness, rewards] = await Promise.all([
    api.validators("head", indices),
    lastEpoch >= 0 ? api.liveness(lastEpoch, indices) : Promise.resolve([]),
    readRewards(api, indices, network.currentEpoch),
  ]);
  const liveByIndex = new Map(liveness.map((l) => [l.index, l.is_live]));
  return validators
    .map((validator) => {
      const view = toValidatorView(
        validator,
        liveByIndex.get(validator.index),
        network.spec,
      );
      return {
        view,
        performance: performanceOf(
          rewards,
          validator.index,
          view.effectiveBalanceGwei,
        ),
        activationEpoch: validator.validator.activation_epoch,
        withdrawalAddress: withdrawalAddressOf(
          validator.validator.withdrawal_credentials,
        ),
      };
    })
    .sort((a, b) => Number(a.view.index) - Number(b.view.index));
}
