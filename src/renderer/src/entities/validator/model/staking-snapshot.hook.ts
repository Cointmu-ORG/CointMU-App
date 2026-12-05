import { useCallback, useEffect, useState } from "react";
import {
  fetchStakingNetwork,
  fetchValidatorSnapshots,
  type StakingNetwork,
  type ValidatorSnapshot,
} from "../api/validator-snapshot.service";

/** Refresh every two slots: new duties and liveness land once per slot. */
const SLOTS_PER_POLL = 2;
const RETRY_AFTER_ERROR_MS = 10_000;
const IPC_PREFIX = /^Error invoking remote method '[^']+': (\w+Error: )?/;

export interface StakingSnapshot {
  readonly network: StakingNetwork;
  readonly validators: readonly ValidatorSnapshot[];
  /** Unix ms of the read. */
  readonly readAt: number;
}

export type StakingSnapshotState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly snapshot: StakingSnapshot }
  | {
      readonly status: "error";
      /** The failure as main reported it, without the IPC wrapper. */
      readonly detail: string;
      /** The last good read, if there was one. */
      readonly last: StakingSnapshot | null;
    };

/** @returns The error text without Electron's "Error invoking remote method" prefix. */
export function errorDetail(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.replace(IPC_PREFIX, "");
}

const lastOf = (state: StakingSnapshotState): StakingSnapshot | null => {
  if (state.status === "ready") return state.snapshot;
  if (state.status === "error") return state.last;
  return null;
};

/**
 * Polls the beacon node through main for the network state and the tracked
 * validators. Devnet mode only: window.api.beacon rejects elsewhere.
 * @param indices - Decimal validator indices to follow.
 * @returns The current read state and a reload that starts over.
 */
export function useStakingSnapshot(indices: readonly string[]): {
  state: StakingSnapshotState;
  reload: () => void;
} {
  const key = indices.join(",");
  const [state, setState] = useState<StakingSnapshotState>({
    status: "loading",
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tracked = key === "" ? [] : key.split(",");
    const tick = async (): Promise<void> => {
      try {
        const network = await fetchStakingNetwork();
        const validators = await fetchValidatorSnapshots(tracked, network);
        if (isCancelled) return;
        setState({
          status: "ready",
          snapshot: { network, validators, readAt: Date.now() },
        });
        timer = setTimeout(tick, network.spec.slotDurationMs * SLOTS_PER_POLL);
      } catch (err) {
        if (isCancelled) return;
        setState((prev) => ({
          status: "error",
          detail: errorDetail(err),
          last: lastOf(prev),
        }));
        timer = setTimeout(tick, RETRY_AFTER_ERROR_MS);
      }
    };
    void tick();
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [key, attempt]);

  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { state, reload };
}
