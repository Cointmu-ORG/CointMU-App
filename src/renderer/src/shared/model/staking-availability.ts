/**
 * @returns True when main found a beacon gateway and pinned chain params
 * for this profile (#194). Without params every beacon read fails closed,
 * so Staking stays hidden instead of full of errors; false before the
 * preload sets the app info.
 */
export function isStakingAvailable(): boolean {
  return window.systemInfo?.isStakingAvailable ?? false;
}

/**
 * @returns True when Staking is shown and pools exist (the devnet mock or a
 * mainnet pool registry): the Delegate controls are shown (doc 5, step 3).
 */
export function isDelegationAvailable(): boolean {
  return window.systemInfo?.isDelegationAvailable ?? false;
}
