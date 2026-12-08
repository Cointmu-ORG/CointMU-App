import type { BeaconApi } from "@bridge/beacon";

export interface DashboardStaking {
  /** Network count at head; null while the gateway refuses the list. */
  readonly activeValidators: number | null;
  readonly trackedCount: number;
  /** Summed balance of the tracked validators at head. */
  readonly trackedBalanceGwei: bigint;
  /** One epoch: main refreshes the network count no faster. */
  readonly epochMs: number;
}

/**
 * Reads the dashboard's staking tiles through main (#194, D1/D2).
 * @param indices - The tracked validator indices; none sends no balance read.
 * @param api - window.api.beacon; tests pass a fake.
 * @returns The tile values and the epoch length to poll at.
 * @throws When any beacon read fails.
 */
export async function fetchDashboardStaking(
  indices: readonly string[],
  api: BeaconApi = window.api.beacon,
): Promise<DashboardStaking> {
  const [spec, activeValidators, balances] = await Promise.all([
    api.chainSpec(),
    api.activeValidatorCount(),
    indices.length === 0 ? [] : api.validatorBalances("head", indices),
  ]);
  return {
    activeValidators,
    trackedCount: indices.length,
    trackedBalanceGwei: balances.reduce(
      (sum, b) => sum + BigInt(b.balance),
      0n,
    ),
    epochMs: spec.slotDurationMs * spec.slotsPerEpoch,
  };
}
