import {
  PoolStatus,
  type Address,
  type ForcedExitState,
  type HeldReport,
  type PoolEventRecord,
  type PoolInfo,
  type PoolSummary,
  type WithdrawalRequest,
} from "../model/staking-pool.types";

/** Deterministic sample data for MockStakingPoolService; never real pools. */

export const WEI_PER_CMU = 10n ** 18n;
/** Fixed "now" of the fixtures (2026-12-04 UTC), in unix seconds. */
export const MOCK_NOW = 1_796_400_000;
const HOUR = 3_600;
const DAY = 24 * HOUR;

export const cmu = (whole: number): bigint => BigInt(whole) * WEI_PER_CMU;

export interface MockPosition {
  shares: bigint;
  costBasis: bigint;
}

/** Mutable state of one mock pool. */
export interface MockPoolState {
  info: PoolInfo;
  summary: PoolSummary;
  heldReport: HeldReport | null;
  forcedExits: ForcedExitState;
  lastFinalizedCumulativeMaxAssets: bigint;
  nextRequestId: bigint;
  /** The single mock delegator's position; null when not delegating here. */
  position: MockPosition | null;
  tickets: WithdrawalRequest[];
  events: PoolEventRecord[];
}

interface PoolSeed {
  readonly id: number;
  readonly name: string;
  readonly commissionBps: number;
  readonly totalCmu: number;
  readonly sharesCmu: number;
  readonly validators: number;
  readonly status?: PoolStatus;
  readonly depositsPaused?: boolean;
  readonly isReportHeld?: boolean;
  readonly exiting?: number;
}

const NO_FORCED_EXITS: ForcedExitState = {
  eligibleAt: 0,
  delaySeconds: 0,
  count: 0,
  forcedExiting: 0,
};

const hexId = (id: number, width: number): string =>
  id.toString(16).padStart(width, "0");
export const mockPoolAddress = (id: number): Address =>
  `0x${"c0ffee".padEnd(34, "0")}${hexId(id, 6)}`;
const operatorAddress = (id: number): Address =>
  `0x${"0be7a7".padEnd(34, "0")}${hexId(id, 6)}`;

function seedPool(seed: PoolSeed): MockPoolState {
  const exiting = seed.exiting ?? 0;
  const summary: PoolSummary = {
    name: seed.name,
    operator: operatorAddress(seed.id),
    commissionBps: seed.commissionBps,
    pendingCommissionBps: 0,
    pendingCommissionEta: 0,
    totalAssets: cmu(seed.totalCmu),
    totalShares: cmu(seed.sharesCmu),
    minDeposit: 0n,
    bufferedAssets: cmu(40),
    reservedAssets: 0n,
    pendingWithdrawalAssets: 0n,
    clBalanceGwei: BigInt(seed.totalCmu) * 10n ** 9n,
    stakedValidators: seed.validators - exiting,
    pendingValidators: 0,
    exitingValidators: exiting,
    lastReportRefSlot: 8_320,
    lastReportTimestamp: MOCK_NOW - HOUR,
    depositsPaused: seed.depositsPaused ?? false,
    reportsPaused: false,
    isReportHeld: seed.isReportHeld ?? false,
  };
  return {
    info: {
      pool: mockPoolAddress(seed.id),
      name: seed.name,
      operator: summary.operator,
      commissionBps: seed.commissionBps,
      totalAssets: summary.totalAssets,
      totalShares: summary.totalShares,
      status: seed.status ?? PoolStatus.ACTIVE,
      isDepositsPaused: summary.depositsPaused,
      stakedValidators: summary.stakedValidators,
      createdAt: MOCK_NOW - 90 * DAY,
    },
    summary,
    heldReport: null,
    forcedExits: NO_FORCED_EXITS,
    lastFinalizedCumulativeMaxAssets: 0n,
    nextRequestId: 1n,
    position: null,
    tickets: [],
    events: [],
  };
}

const SEEDS: readonly PoolSeed[] = [
  {
    id: 1,
    name: "Nusantara Stake",
    commissionBps: 500,
    totalCmu: 182_400,
    sharesCmu: 180_000,
    validators: 3,
  },
  {
    id: 2,
    name: "Borobudur Nodes",
    commissionBps: 350,
    totalCmu: 96_150,
    sharesCmu: 95_000,
    validators: 2,
  },
  {
    id: 3,
    name: "Kopi Validators",
    commissionBps: 800,
    totalCmu: 54_900,
    sharesCmu: 54_000,
    validators: 2,
    isReportHeld: true,
  },
  {
    id: 4,
    name: "Lighthouse CMU",
    commissionBps: 200,
    totalCmu: 240_000,
    sharesCmu: 236_000,
    validators: 4,
    depositsPaused: true,
  },
  {
    id: 5,
    name: "Garuda Pool",
    commissionBps: 400,
    totalCmu: 31_200,
    sharesCmu: 31_000,
    validators: 3,
    exiting: 2,
  },
  {
    id: 6,
    name: "Merapi Stake",
    commissionBps: 600,
    totalCmu: 12_700,
    sharesCmu: 12_600,
    validators: 1,
    status: PoolStatus.CLOSED,
  },
  {
    id: 7,
    name: "Retired Pool",
    commissionBps: 300,
    totalCmu: 1_000,
    sharesCmu: 1_000,
    validators: 0,
    status: PoolStatus.DELISTED,
  },
];

export { seedPool, SEEDS, DAY, HOUR };
