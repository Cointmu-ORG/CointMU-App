import type { BeaconAttestationRewards } from "@bridge/beacon";

/** One validator's attestation result in one epoch. */
export interface EpochResult {
  readonly epoch: number;
  /** head + target + source, in gwei; negative after a missed attestation. */
  readonly rewardGwei: bigint;
  /** The target vote was missed (its reward is negative). */
  readonly isMissed: boolean;
}

/** Attestation rewards of one epoch, as the beacon API returns them. */
export interface EpochRewards {
  readonly epoch: number;
  readonly rewards: BeaconAttestationRewards;
}

export interface ValidatorPerformance {
  /** Newest epoch first. */
  readonly epochs: readonly EpochResult[];
  readonly missedCount: number;
  /** Sum of rewardGwei over the epochs. */
  readonly totalRewardGwei: bigint;
  /** Reward one epoch pays a validator that attests perfectly, in gwei. */
  readonly idealRewardGwei: bigint | null;
}

const toGwei = (value: string): bigint => BigInt(value);

/**
 * @param epochs - Attestation rewards per epoch, any order.
 * @param index - The validator index.
 * @param effectiveBalanceGwei - Its effective balance, to find its ideal reward.
 * @returns Its per-epoch results, missed count and ideal reward. Epochs that
 *   do not list the validator are skipped.
 */
export function performanceOf(
  epochs: readonly EpochRewards[],
  index: string,
  effectiveBalanceGwei: bigint,
): ValidatorPerformance {
  const results: EpochResult[] = [];
  let idealRewardGwei: bigint | null = null;
  for (const { epoch, rewards } of [...epochs].sort(
    (a, b) => b.epoch - a.epoch,
  )) {
    const own = rewards.total_rewards.find((r) => r.validator_index === index);
    if (!own) continue;
    const target = toGwei(own.target);
    results.push({
      epoch,
      rewardGwei: toGwei(own.head) + target + toGwei(own.source),
      isMissed: target < 0n,
    });
    const ideal = rewards.ideal_rewards.find(
      (r) => toGwei(r.effective_balance) === effectiveBalanceGwei,
    );
    if (idealRewardGwei === null && ideal) {
      idealRewardGwei =
        toGwei(ideal.head) + toGwei(ideal.target) + toGwei(ideal.source);
    }
  }
  return {
    epochs: results,
    missedCount: results.filter((r) => r.isMissed).length,
    totalRewardGwei: results.reduce((sum, r) => sum + r.rewardGwei, 0n),
    idealRewardGwei,
  };
}

/**
 * What being offline costs: the ideal reward forgone in each missed epoch
 * plus the penalty actually taken. Principal is never part of it.
 * @returns The estimated loss in gwei, 0 when nothing was missed.
 */
export function offlineCostGwei(performance: ValidatorPerformance): bigint {
  const missed = performance.epochs.filter((e) => e.isMissed);
  const forgone = (performance.idealRewardGwei ?? 0n) * BigInt(missed.length);
  const penalties = missed.reduce((sum, e) => sum - e.rewardGwei, 0n);
  return forgone + penalties;
}
