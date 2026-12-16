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
 * Follows main's node mode switches (node:modeChanged).
 * @returns Stops following.
 */
export function syncNodeMode(): () => void {
  return window.api.node.onModeChanged((mode) => {
    useNodeMode.setState({ mode });
  });
}
