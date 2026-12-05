import {
  WithdrawalStatus,
  type Address,
  type PoolEvent,
  type WithdrawalRequest,
} from "../model/staking-pool.types";
import {
  DAY,
  HOUR,
  MOCK_NOW,
  SEEDS,
  cmu,
  seedPool,
  type MockPoolState,
} from "./mock-fixtures";

/** Owner placeholder; the mock answers with the caller's address instead. */
export const MOCK_OWNER: Address = `0x${"0".repeat(40)}`;

const NUSANTARA = 0;
const KOPI = 2;
const GARUDA = 4;

interface TicketSeed {
  readonly id: number;
  readonly status: WithdrawalRequest["status"];
  readonly maxCmu: number;
  readonly cumulativeCmu: number;
  /** Seconds before MOCK_NOW. */
  readonly requestedAgo: number;
  /** Seconds before MOCK_NOW; omit while pending. */
  readonly finalizedAgo?: number;
}

function ticket(seed: TicketSeed): WithdrawalRequest {
  const isFinal = seed.status !== WithdrawalStatus.PENDING;
  return {
    id: BigInt(seed.id),
    owner: MOCK_OWNER,
    status: seed.status,
    shares: cmu(seed.maxCmu),
    maxAssets: cmu(seed.maxCmu),
    assets: isFinal ? cmu(seed.maxCmu) : 0n,
    cumulativeMaxAssets: cmu(seed.cumulativeCmu),
    requestedAt: MOCK_NOW - seed.requestedAgo,
    finalizedAt:
      seed.finalizedAgo === undefined ? 0 : MOCK_NOW - seed.finalizedAgo,
  };
}

function pushEvents(
  state: MockPoolState,
  events: readonly (PoolEvent & { ago: number })[],
): void {
  for (const { ago, ...event } of events) {
    state.events.push({
      ...event,
      pool: state.info.pool,
      timestamp: MOCK_NOW - ago,
    } as MockPoolState["events"][number]);
  }
}

const withdrawalRequested = (
  requestId: bigint,
  maxCmu: number,
  ago: number,
) => ({
  kind: "WithdrawalRequested" as const,
  requestId,
  shares: cmu(maxCmu),
  maxAssets: cmu(maxCmu),
  ago,
});

/** Delegating, with one ticket in each state: queued, ready to claim, claimed. */
function withPosition(state: MockPoolState): void {
  state.position = { shares: cmu(288), costBasis: cmu(280) };
  state.tickets = [
    ticket({
      id: 12,
      status: WithdrawalStatus.PENDING,
      maxCmu: 200,
      cumulativeCmu: 6_440,
      requestedAgo: 2 * HOUR,
    }),
    ticket({
      id: 9,
      status: WithdrawalStatus.FINALIZED,
      maxCmu: 150,
      cumulativeCmu: 4_900,
      requestedAgo: 10 * DAY,
      finalizedAgo: DAY,
    }),
    ticket({
      id: 4,
      status: WithdrawalStatus.CLAIMED,
      maxCmu: 80,
      cumulativeCmu: 2_100,
      requestedAgo: 20 * DAY,
      finalizedAgo: 15 * DAY,
    }),
  ];
  state.nextRequestId = 13n;
  state.lastFinalizedCumulativeMaxAssets = cmu(5_000);
  state.summary = {
    ...state.summary,
    reservedAssets: cmu(150),
    pendingWithdrawalAssets: cmu(1_440),
  };
  const { totalAssets, totalShares } = state.summary;
  const report = (ago: number, rewardsCmu: number, step: number) => ({
    kind: "ReportApplied" as const,
    ago,
    refSlot: 8_320 - step * 32,
    rewards: cmu(rewardsCmu),
    totalAssets: totalAssets - cmu(step * 24),
    totalShares,
  });
  pushEvents(state, [
    report(HOUR, 24, 0),
    report(DAY, 24, 1),
    report(2 * DAY, 23, 2),
    withdrawalRequested(12n, 200, 2 * HOUR),
    withdrawalRequested(9n, 150, 10 * DAY),
    {
      kind: "WithdrawalClaimed",
      requestId: 4n,
      assets: cmu(80),
      ago: 14 * DAY,
    },
    withdrawalRequested(4n, 80, 20 * DAY),
    // 710 in, 430 sent to withdrawal: 280 net deposits.
    { kind: "Deposited", assets: cmu(710), shares: cmu(710), ago: 30 * DAY },
  ]);
}

/** A loss report broke the bound and waits for the guardian. */
function withHeldReport(state: MockPoolState): void {
  state.position = { shares: cmu(50), costBasis: cmu(50) };
  state.heldReport = {
    reportHash: `0x${"ab".repeat(32)}`,
    refSlot: 8_352,
    firstHeldRefSlot: 8_352,
    reason: "MAX_LOSS",
  };
  pushEvents(state, [
    { kind: "ReportHeld", refSlot: 8_352, ago: 2 * HOUR },
    { kind: "Deposited", assets: cmu(50), shares: cmu(50), ago: 10 * DAY },
  ]);
}

/** The queue waited past the delay; two validators were forced out. */
function withForcedExits(state: MockPoolState): void {
  state.forcedExits = {
    eligibleAt: MOCK_NOW - DAY,
    delaySeconds: 7 * DAY,
    count: 0,
    forcedExiting: 2,
  };
  state.summary = { ...state.summary, pendingWithdrawalAssets: cmu(9_800) };
  pushEvents(state, [
    {
      kind: "ValidatorExitRequested",
      validatorId: 0,
      isForced: true,
      ago: DAY,
    },
    {
      kind: "ValidatorExitRequested",
      validatorId: 1,
      isForced: true,
      ago: DAY,
    },
  ]);
}

/**
 * @returns A fresh copy of every mock pool, in registry order, with the
 *   edge states the UI must show: held report, paused deposits, forced exits,
 *   a closed and a delisted pool, and a position with all ticket states.
 */
export function createMockState(): MockPoolState[] {
  const pools = SEEDS.map(seedPool);
  withPosition(pools[NUSANTARA]);
  withHeldReport(pools[KOPI]);
  withForcedExits(pools[GARUDA]);
  return pools;
}
