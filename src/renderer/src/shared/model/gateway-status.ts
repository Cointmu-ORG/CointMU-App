import { create } from "zustand";
import { GatewayState, type GatewayStatus } from "@bridge/types";

// Design 1.4: data the user still sees but that may be out of date.
const STALE_STATES: ReadonlySet<GatewayState> = new Set([
  GatewayState.UNREACHABLE,
  GatewayState.LOST,
  GatewayState.WRONG_CHAIN,
]);

/**
 * @param status - The gateway status; null on the local node.
 * @returns The i18n key of why writes are off, or null when they may go out.
 */
export function writeBlockKeyOf(status: GatewayStatus | null): string | null {
  if (status === null || status.state === GatewayState.CONNECTED) return null;
  return `node:gateway.writeBlocked.${status.state}`;
}

/**
 * @param status - The gateway status; null on the local node.
 * @returns True when balances on screen are from before the gateways failed.
 */
export function isStaleStatus(status: GatewayStatus | null): boolean {
  return status !== null && STALE_STATES.has(status.state);
}

interface GatewayStatusState {
  /** null on the local node, or before main answered. */
  status: GatewayStatus | null;
  setStatus: (status: GatewayStatus | null) => void;
}

export const useGatewayStatus = create<GatewayStatusState>((set) => ({
  status: null,
  setStatus: (status) => set({ status }),
}));

/**
 * Follows main's gateway status: reads it once, then every change.
 * @returns Stops following.
 */
export function syncGatewayStatus(): () => void {
  const { setStatus } = useGatewayStatus.getState();
  const unsubscribe = window.api.gateway.onStatus(setStatus);
  window.api.gateway
    .getStatus()
    .then((initial) => {
      // A pushed change that arrived first is newer than this read.
      if (useGatewayStatus.getState().status === null) setStatus(initial);
    })
    .catch((err: unknown) => {
      console.error("[gateway] Failed to read the gateway status", err);
    });
  return unsubscribe;
}
