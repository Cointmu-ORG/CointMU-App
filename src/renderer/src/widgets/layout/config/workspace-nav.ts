export const DASHBOARD_VIEW = "dashboard";
export const STAKING_VIEW = "staking";

/**
 * Whether Staking is shown: main found a beacon gateway and pinned chain
 * params for this profile (#194). Without params every beacon read fails
 * closed, so the page stays hidden instead of full of errors.
 * @returns window.systemInfo.isStakingAvailable, false before the preload sets it.
 */
export function readIsStakingAvailable(): boolean {
  return window.systemInfo?.isStakingAvailable ?? false;
}

/**
 * Route guard: a staking view requested where Staking is not available
 * (stale state, a stray navigate call) falls back to the dashboard.
 * @param view - The requested view.
 * @param isStakingAvailable - readIsStakingAvailable().
 * @returns The view to render.
 */
export function routableView(
  view: string,
  isStakingAvailable: boolean,
): string {
  if (view === STAKING_VIEW && !isStakingAvailable) return DASHBOARD_VIEW;
  return view;
}
