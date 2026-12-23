import type { BeaconChainHead, BeaconChainSpec } from "@bridge/beacon";

/** The specs' FAR_FUTURE_EPOCH: the event is not planned. */
const FAR_FUTURE_EPOCH = "18446744073709551615";

/** @returns A beacon API epoch as a number; null when it is not set. */
export function epochOrNull(epoch: string): number | null {
  return epoch === FAR_FUTURE_EPOCH ? null : Number(epoch);
}

interface ExitEpochs {
  readonly activationEpoch: string;
  readonly exitEpoch: number | null;
  readonly withdrawableEpoch: number | null;
}

interface ExitClock {
  readonly spec: BeaconChainSpec;
  readonly head: Pick<BeaconChainHead, "headSlot">;
  readonly currentEpoch: number;
}

/** Unix ms; null while the chain has not set the epoch. */
export interface ExitTimes {
  /** Whether it has been active for SHARD_COMMITTEE_PERIOD. */
  readonly canExit: boolean;
  readonly earliestExitMs: number | null;
  /** If it exited now: no payout before this time. */
  readonly earliestPayoutMs: number;
  readonly exitMs: number | null;
  readonly withdrawableMs: number | null;
}

/**
 * The exit rules of the chain as times, from its own slot length.
 * @param epochs - The validator's epochs.
 * @param network - The chain constants and head.
 * @param readAt - When the head was read, in Unix ms.
 */
export function exitTimesOf(
  epochs: ExitEpochs,
  { spec, head, currentEpoch }: ExitClock,
  readAt: number,
): ExitTimes {
  const timeOf = (epoch: number | null): number | null =>
    epoch === null
      ? null
      : readAt +
        (epoch * spec.slotsPerEpoch - head.headSlot) * spec.slotDurationMs;
  const activation = epochOrNull(epochs.activationEpoch);
  const firstExit =
    activation === null ? null : activation + spec.shardCommitteePeriod;
  return {
    canExit: firstExit !== null && currentEpoch >= firstExit,
    earliestExitMs: timeOf(firstExit),
    earliestPayoutMs:
      readAt +
      spec.minWithdrawabilityDelay * spec.slotsPerEpoch * spec.slotDurationMs,
    exitMs: timeOf(epochs.exitEpoch),
    withdrawableMs: timeOf(epochs.withdrawableEpoch),
  };
}
