import type { FullNodeProgress } from "@bridge/node-progress";
import type {
  FullModeAvailability,
  NodeMode,
  SwitchResult,
} from "@bridge/types";

/**
 * @returns Disk and RAM (R18) and the start refusal that keep full mode off.
 */
function getFullModeAvailability(): Promise<FullModeAvailability> {
  return window.api.node.getFullModeAvailability();
}

/**
 * Asks main to switch the node mode while the app runs (Task C1).
 * @param request - The target mode; full to light, the user's confirmation.
 * @returns ok, or why the mode did not change.
 */
function setNodeMode(request: {
  mode: NodeMode;
  isConfirmed?: boolean;
}): Promise<SwitchResult> {
  return window.api.node.setMode(request);
}

/**
 * @returns What the full node does on its way to serving reads (#260); null in
 *   light mode and after a failed start.
 */
function getFullNodeProgress(): Promise<FullNodeProgress | null> {
  return window.api.node.getFullNodeProgress();
}

export { getFullModeAvailability, getFullNodeProgress, setNodeMode };
