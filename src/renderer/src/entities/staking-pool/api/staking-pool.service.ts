import type {
  Address,
  ForcedExitState,
  HeldReport,
  PoolErrorName,
  PoolEventRecord,
  PoolInfo,
  PoolSummary,
  Position,
  WithdrawalRequest,
} from "../model/staking-pool.types";

/** Where the pool data comes from; the UI shows a MOCK badge for "mock". */
export type StakingPoolSource = "mock" | "contract";

/** A paged pool list, as IStakingPoolRegistry.getPools returns it. */
export interface PoolPage {
  readonly pools: readonly PoolInfo[];
  readonly total: number;
}

/** Arguments every write shares. The password unlocks the signing key. */
interface WriteBase {
  readonly pool: Address;
  readonly account: Address;
  readonly password: string;
}
export interface DepositRequest extends WriteBase {
  readonly assets: bigint;
}
export interface WithdrawRequest extends WriteBase {
  readonly shares: bigint;
}
export interface ClaimRequest extends WriteBase {
  readonly requestId: bigint;
}

/** A contract revert, by the error name in the pool ABI. */
export class PoolError extends Error {
  override name = "PoolError";
  constructor(
    readonly errorName: PoolErrorName,
    readonly args: readonly unknown[] = [],
  ) {
    super(`staking pool reverted with ${errorName}`);
  }
}

/**
 * Everything the staking UI reads from or sends to the pool contracts. The
 * mock (MockStakingPoolService) and the later contract client both implement
 * it, so swapping them does not touch the UI. Reads mirror the contract
 * views; writes resolve once the change is final (mined, or simulated).
 */
export interface StakingPoolService {
  readonly source: StakingPoolSource;
  /** Registry rows by creation index, every status included. */
  getPools(offset: number, limit: number): Promise<PoolPage>;
  /** @throws {PoolError} UnknownPool for an address the registry did not create. */
  getPool(pool: Address): Promise<PoolInfo>;
  poolSummary(pool: Address): Promise<PoolSummary>;
  positionOf(pool: Address, account: Address): Promise<Position>;
  /** The account's tickets, newest first. */
  withdrawalRequestsOf(
    pool: Address,
    account: Address,
  ): Promise<readonly WithdrawalRequest[]>;
  lastFinalizedCumulativeMaxAssets(pool: Address): Promise<bigint>;
  /** Null when no report is held. */
  heldReport(pool: Address): Promise<HeldReport | null>;
  forcedExits(pool: Address): Promise<ForcedExitState>;
  convertToShares(pool: Address, assets: bigint): Promise<bigint>;
  /** Pool and account events, newest first. */
  eventsOf(
    pool: Address,
    account: Address,
  ): Promise<readonly PoolEventRecord[]>;
  /** @throws {PoolError} DepositsPaused, ReportIsHeld, DepositTooSmall, ZeroAmount. */
  deposit(request: DepositRequest): Promise<{ readonly shares: bigint }>;
  /** @throws {PoolError} ZeroShares, InsufficientShares. */
  requestWithdraw(
    request: WithdrawRequest,
  ): Promise<{ readonly requestId: bigint }>;
  /** @throws {PoolError} UnknownRequest, NotRequestOwner, InvalidRequestStatus. */
  claim(request: ClaimRequest): Promise<{ readonly assets: bigint }>;
}
