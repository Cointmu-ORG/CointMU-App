import type { AccountCrossCheck } from "@bridge/types";

/**
 * Compares the sender's nonce and balance on two gateways (design 1.3).
 * @param address - The sending account.
 * @returns The outcome; null on the local node.
 */
export function crossCheckAccount(
  address: string,
): Promise<AccountCrossCheck | null> {
  return window.api.gateway.crossCheckAccount(address);
}
