import { useEffect, useState } from "react";
import { fetchDashboardStaking } from "../api/dashboard-staking.service";

const RETRY_AFTER_ERROR_MS = 10_000;

export type DashboardStakingState =
  | { readonly status: "loading" }
  | {
      readonly status: "ready";
      /** null while the gateway refuses the validator list: shown as "--". */
      readonly activeValidators: number | null;
      readonly trackedCount: number;
      readonly trackedBalanceGwei: bigint;
    }
  | { readonly status: "error" };

/**
 * Polls the dashboard's staking tiles once per epoch, and again after
 * RETRY_AFTER_ERROR_MS when a read fails. Mount only where Staking is available.
 * @param indices - The tracked validator indices.
 * @returns The current read state.
 */
export function useDashboardStaking(
  indices: readonly string[],
): DashboardStakingState {
  const key = indices.join(",");
  const [state, setState] = useState<DashboardStakingState>({
    status: "loading",
  });

  useEffect(() => {
    let isCancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tracked = key === "" ? [] : key.split(",");
    const tick = async (): Promise<void> => {
      try {
        const { epochMs, ...tiles } = await fetchDashboardStaking(tracked);
        if (isCancelled) return;
        setState({ status: "ready", ...tiles });
        timer = setTimeout(tick, epochMs);
      } catch {
        // The tiles show "--" and a caption; the staking page has the detail.
        if (isCancelled) return;
        setState({ status: "error" });
        timer = setTimeout(tick, RETRY_AFTER_ERROR_MS);
      }
    };
    void tick();
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  return state;
}
