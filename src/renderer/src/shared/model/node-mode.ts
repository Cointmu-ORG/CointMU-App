import { create } from "zustand";
import type { NodeMode } from "@bridge/types";

interface NodeModeState {
  /** The mode main reported after launch (C1); null until it changes. */
  mode: NodeMode | null;
}

export const useNodeMode = create<NodeModeState>(() => ({ mode: null }));

const isFull = (live: NodeMode | null): boolean =>
  (live ?? window.systemInfo?.nodeMode) === "full";

/**
 * @returns True when a local node runs (full mode). Light mode, or no app
 * info yet, hides the geth-only controls (design 1.5). Reads the live mode
 * once main switched it, else the launch mode.
 */
export function isFullNodeMode(): boolean {
  return isFull(useNodeMode.getState().mode);
}

/** @returns isFullNodeMode, re-rendering the component on every switch. */
export function useIsFullNodeMode(): boolean {
  return isFull(useNodeMode((state) => state.mode));
}

/**
 * Follows main's node mode: reads it once (the launch snapshot can be stale
 * after a failed launch start or in a window opened later), then each switch.
 * @returns Stops following.
 */
export function syncNodeMode(): () => void {
  const unsubscribe = window.api.node.onModeChanged((mode) => {
    useNodeMode.setState({ mode });
  });
  window.api.node
    .getMode()
    .then((mode) => {
      // A pushed change that arrived first is newer than this read.
      if (useNodeMode.getState().mode === null) useNodeMode.setState({ mode });
    })
    .catch((err: unknown) => {
      console.error("[node-mode] Failed to read the node mode", err);
    });
  return unsubscribe;
}
