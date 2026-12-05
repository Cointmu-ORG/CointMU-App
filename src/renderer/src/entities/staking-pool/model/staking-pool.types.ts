/**
 * TypeScript view of the staking pool contracts the app talks to: the
 * delegator-facing part of IStakingPool and IStakingPoolRegistry.
 *
 * Shape source: Cointmu-ORG/CointMU-Contracts, branch feat/staking-pool-spec,
 * commit c55b27f (PR #1). Only the ABI shape is mirrored here; operator,
 * oracle and governance calls are left out because the app never makes them.
 * Amounts are wei as bigint, consensus amounts are gwei, times are unix
 * seconds, addresses are 0x strings.
 */

export type Address = `0x${string}`;

/** Registry listing status (IStakingPoolRegistry.PoolStatus). */
export const PoolStatus = {
  NONE: 0,
  ACTIVE: 1,
  /** Listed, but the app hides the deposit action. */
  CLOSED: 2,
  /** Hidden from the default list; withdrawals still work. */
  DELISTED: 3,
} as const;
export type PoolStatus = (typeof PoolStatus)[keyof typeof PoolStatus];

/** Lifecycle of a withdrawal ticket (IStakingPool.WithdrawalStatus). */
export const WithdrawalStatus = {
  NONE: 0,
  /** Shares escrowed, waiting for liquidity and the next report. */
  PENDING: 1,
  /** Value fixed and set aside; the owner can claim it now. */
  FINALIZED: 2,
  CLAIMED: 3,
} as const;
export type WithdrawalStatus =
  (typeof WithdrawalStatus)[keyof typeof WithdrawalStatus];

/** One pool list row (IStakingPoolRegistry.PoolInfo). */
export interface PoolInfo {
  readonly pool: Address;
  readonly name: string;
  readonly operator: Address;
  readonly commissionBps: number;
  readonly totalAssets: bigint;
  readonly totalShares: bigint;
  readonly status: PoolStatus;
  readonly isDepositsPaused: boolean;
  readonly stakedValidators: number;
  readonly createdAt: number;
}

/** Pool detail (IStakingPool.PoolSummary). */
export interface PoolSummary {
  readonly name: string;
  readonly operator: Address;
  readonly commissionBps: number;
  /** 0 with eta 0 when no change is pending. */
  readonly pendingCommissionBps: number;
  readonly pendingCommissionEta: number;
  readonly totalAssets: bigint;
  readonly totalShares: bigint;
  readonly minDeposit: bigint;
  readonly bufferedAssets: bigint;
  readonly reservedAssets: bigint;
  readonly pendingWithdrawalAssets: bigint;
  readonly clBalanceGwei: bigint;
  readonly stakedValidators: number;
  readonly pendingValidators: number;
  readonly exitingValidators: number;
  readonly lastReportRefSlot: number;
  readonly lastReportTimestamp: number;
  readonly depositsPaused: boolean;
  readonly reportsPaused: boolean;
  /** A report broke a sanity bound: deposits and finalization stop. */
  readonly isReportHeld: boolean;
}

/** One account's position (IStakingPool.Position). */
export interface Position {
  readonly shares: bigint;
  /** Current value of `shares`. Rewards are already in it. */
  readonly assets: bigint;
  /** Deposits minus the cost of shares sent to withdrawal. */
  readonly costBasis: bigint;
  readonly pendingWithdrawalShares: bigint;
  readonly claimableAssets: bigint;
}

/** One withdrawal ticket (IStakingPool.WithdrawalRequest). */
export interface WithdrawalRequest {
  readonly id: bigint;
  readonly owner: Address;
  readonly status: WithdrawalStatus;
  readonly shares: bigint;
  /** Value at request time; the final value is never higher. */
  readonly maxAssets: bigint;
  /** Final value; 0 while pending. */
  readonly assets: bigint;
  readonly cumulativeMaxAssets: bigint;
  readonly requestedAt: number;
  readonly finalizedAt: number;
}

/** The held report, if any (IStakingPool.heldReport). */
export interface HeldReport {
  readonly reportHash: `0x${string}`;
  readonly refSlot: number;
  readonly firstHeldRefSlot: number;
  readonly reason: string;
}

/** Forced-exit state (forcedExitEligibleAt, forcedExitDelay, forcedExitCount). */
export interface ForcedExitState {
  /** 0 when no request is pending. */
  readonly eligibleAt: number;
  readonly delaySeconds: number;
  /** Validators a trigger would exit now; 0 when not allowed. */
  readonly count: number;
  /** Validators whose exit was forced and that have not exited yet. */
  readonly forcedExiting: number;
}

/** Events the position history reads. */
export type PoolEvent =
  | {
      readonly kind: "Deposited";
      readonly assets: bigint;
      readonly shares: bigint;
    }
  | {
      readonly kind: "WithdrawalRequested";
      readonly requestId: bigint;
      readonly shares: bigint;
      readonly maxAssets: bigint;
    }
  | {
      readonly kind: "WithdrawalFinalized" | "WithdrawalClaimed";
      readonly requestId: bigint;
      readonly assets: bigint;
    }
  | {
      readonly kind: "ReportApplied";
      readonly refSlot: number;
      /** Pool value change over the frame; negative after losses. */
      readonly rewards: bigint;
      readonly totalAssets: bigint;
      readonly totalShares: bigint;
    }
  | { readonly kind: "ReportHeld"; readonly refSlot: number }
  | {
      readonly kind: "ValidatorExitRequested";
      readonly validatorId: number;
      readonly isForced: boolean;
    }
  | { readonly kind: "DepositsPausedSet"; readonly isPaused: boolean };

export type PoolEventRecord = PoolEvent & {
  readonly pool: Address;
  readonly timestamp: number;
};

/** Contract errors a delegator can hit, by name. */
export const PoolErrorName = {
  ZERO_AMOUNT: "ZeroAmount",
  ZERO_SHARES: "ZeroShares",
  DEPOSIT_TOO_SMALL: "DepositTooSmall",
  DEPOSITS_PAUSED: "DepositsPaused",
  REPORT_IS_HELD: "ReportIsHeld",
  INSUFFICIENT_SHARES: "InsufficientShares",
  UNKNOWN_REQUEST: "UnknownRequest",
  NOT_REQUEST_OWNER: "NotRequestOwner",
  INVALID_REQUEST_STATUS: "InvalidRequestStatus",
  TRANSFER_FAILED: "TransferFailed",
  UNKNOWN_POOL: "UnknownPool",
  PAGE_LIMIT_TOO_LARGE: "PageLimitTooLarge",
} as const;
export type PoolErrorName = (typeof PoolErrorName)[keyof typeof PoolErrorName];
