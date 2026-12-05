export const DASHBOARD_VIEW = "dashboard";
export const STAKING_VIEW = "staking";

/**
 * Whether the Staking item is shown. Staking reads a beacon API, and only a
 * dev-only devnet session (chain 19129, PoS) has one until the node
 * architecture is decided.
 * @param devnetChainId - readDevnetChainId(): set by main from getDevnetConfig().
 * @returns True in devnet mode.
 */
export function isStakingAvailable(devnetChainId: number | null): boolean {
  return devnetChainId !== null;
}

/**
 * Route guard: a staking view requested where Staking is not available
 * (stale state, a stray navigate call) falls back to the dashboard.
 * @returns The view to render.
 */
export function routableView(
  view: string,
  devnetChainId: number | null,
): string {
  if (view === STAKING_VIEW && !isStakingAvailable(devnetChainId)) {
    return DASHBOARD_VIEW;
  }
  return view;
}
