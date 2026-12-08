import type { GatewayStatus } from "@bridge/types";

/**
 * Probes every gateway now, ignoring backoff (the banner's Retry).
 * @returns The status after the probe round; null on the local node.
 */
export function retryGateways(): Promise<GatewayStatus | null> {
  return window.api.gateway.retry();
}

/** Clears the cross-check mismatch in main (the banner's Dismiss). */
export function dismissMismatch(): Promise<void> {
  return window.api.gateway.dismissMismatch();
}
