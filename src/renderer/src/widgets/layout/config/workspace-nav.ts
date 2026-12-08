export const DASHBOARD_VIEW = "dashboard";
export const STAKING_VIEW = "staking";

/**
 * Route guard: a staking view requested where Staking is not available
 * (stale state, a stray navigate call) falls back to the dashboard.
 * @param view - The requested view.
 * @param isStakingAvailable - isStakingAvailable() from shared/model.
 * @returns The view to render.
 */
export function routableView(
  view: string,
  isStakingAvailable: boolean,
): string {
  if (view === STAKING_VIEW && !isStakingAvailable) return DASHBOARD_VIEW;
  return view;
}
