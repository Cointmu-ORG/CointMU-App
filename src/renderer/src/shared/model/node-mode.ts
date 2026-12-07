/**
 * @returns True when a local node runs (full mode). Light mode, or no app
 * info yet, hides the geth-only controls (design 1.5).
 */
export function isFullNodeMode(): boolean {
  return window.systemInfo?.nodeMode === "full";
}
