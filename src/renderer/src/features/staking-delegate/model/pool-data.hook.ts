import { useCallback, useEffect, useState } from "react";
import {
  stakingPoolService,
  type Address,
  type ForcedExitState,
  type HeldReport,
  type PoolEventRecord,
  type PoolInfo,
  type PoolSummary,
  type Position,
  type StakingPoolService,
  type WithdrawalRequest,
} from "@/entities/staking-pool";

/** Enough for every pool the mock lists; the contract caps a page at 100. */
const POOL_PAGE_SIZE = 50;

export type Loadable<T> =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly data: T }
  | { readonly status: "error"; readonly detail: string };

export interface PoolDetail {
  readonly info: PoolInfo;
  readonly summary: PoolSummary;
  readonly position: Position;
  readonly tickets: readonly WithdrawalRequest[];
  readonly lastFinalizedCumulative: bigint;
  readonly heldReport: HeldReport | null;
  readonly forcedExits: ForcedExitState;
  readonly events: readonly PoolEventRecord[];
  /** When this was read, in unix seconds; the clock for period figures. */
  readonly readAtSeconds: number;
}

const MS_PER_SECOND = 1000;

const detailOf = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/**
 * Runs a read and keeps its result; reload runs it again.
 * @param read - The read; a new function identity starts a new read.
 */
function useLoadable<T>(read: () => Promise<T>): {
  state: Loadable<T>;
  reload: () => void;
} {
  const [state, setState] = useState<Loadable<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let isCancelled = false;
    read().then(
      (data) => !isCancelled && setState({ status: "ready", data }),
      (err: unknown) =>
        !isCancelled && setState({ status: "error", detail: detailOf(err) }),
    );
    return () => {
      isCancelled = true;
    };
  }, [read, attempt]);
  return { state, reload: useCallback(() => setAttempt((n) => n + 1), []) };
}

export interface PoolRow {
  readonly info: PoolInfo;
  /** From the pool itself: the registry row does not carry it. */
  readonly isReportHeld: boolean;
}

/** Reads the registry's pools and whether each one holds a report. */
export async function readPoolRows(
  service: StakingPoolService,
): Promise<PoolRow[]> {
  const { pools } = await service.getPools(0, POOL_PAGE_SIZE);
  return Promise.all(
    pools.map(async (info) => ({
      info,
      isReportHeld: (await service.poolSummary(info.pool)).isReportHeld,
    })),
  );
}

/** @returns Every pool the registry lists, delisted ones included. */
export function usePools(service: StakingPoolService = stakingPoolService) {
  const read = useCallback(() => readPoolRows(service), [service]);
  return useLoadable(read);
}

/** Reads one pool and the account's position, tickets and history in it. */
export async function readPoolDetail(
  service: StakingPoolService,
  pool: Address,
  account: Address,
  nowSeconds: () => number = () => Math.floor(Date.now() / MS_PER_SECOND),
): Promise<PoolDetail> {
  const [info, summary, position, tickets, lastFinalized, held, exits, events] =
    await Promise.all([
      service.getPool(pool),
      service.poolSummary(pool),
      service.positionOf(pool, account),
      service.withdrawalRequestsOf(pool, account),
      service.lastFinalizedCumulativeMaxAssets(pool),
      service.heldReport(pool),
      service.forcedExits(pool),
      service.eventsOf(pool, account),
    ]);
  return {
    info,
    summary,
    position,
    tickets,
    lastFinalizedCumulative: lastFinalized,
    heldReport: held,
    forcedExits: exits,
    events,
    readAtSeconds: nowSeconds(),
  };
}

/** @returns The pool's detail for the account, reloadable after a write. */
export function usePoolDetail(
  pool: Address,
  account: Address,
  service: StakingPoolService = stakingPoolService,
) {
  const read = useCallback(
    () => readPoolDetail(service, pool, account),
    [service, pool, account],
  );
  return useLoadable(read);
}
