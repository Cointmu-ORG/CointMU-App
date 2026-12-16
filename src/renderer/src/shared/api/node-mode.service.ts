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

export { getFullModeAvailability, setNodeMode };
