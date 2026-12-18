import type { ServerReachability } from "@bridge/types";

/** @returns Whether the CointMU servers answered the last read. */
export function getServerReachability(): Promise<ServerReachability> {
  return window.api.servers.getReachability();
}

/**
 * @param callback - Called on every reachability change.
 * @returns Unsubscribes.
 */
export function subscribeServerReachability(
  callback: (state: ServerReachability) => void,
): () => void {
  return window.api.servers.onReachability(callback);
}
