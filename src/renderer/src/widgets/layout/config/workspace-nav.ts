export const MINING_VIEW = "miner";
export const STAKING_VIEW = "staking";

/**
 * Which item fills the Mining slot of the sidebar. Staking exists only in a
 * dev-only devnet session (chain 19129, PoS); every other session keeps
 * Mining exactly as it was.
 * @param devnetChainId - readDevnetChainId(): set by main from getDevnetConfig().
 * @returns "staking" in devnet mode, else "miner".
 */
export function stakeOrMineView(
  devnetChainId: number | null,
): typeof MINING_VIEW | typeof STAKING_VIEW {
  return devnetChainId === null ? MINING_VIEW : STAKING_VIEW;
}

/**
 * Route guard: a staking view requested outside devnet mode (stale state,
 * a stray navigate call) falls back to Mining.
 * @returns The view to render.
 */
export function routableView(
  view: string,
  devnetChainId: number | null,
): string {
  if (view === STAKING_VIEW || view === MINING_VIEW) {
    return stakeOrMineView(devnetChainId);
  }
  return view;
}
