import { call } from "@/shared/api";
import type { Address } from "@/entities/staking-pool";

const LATEST_BLOCK_TAG = "latest";
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/**
 * @returns The account's CMU balance in wei, exact (the store keeps a
 *   rounded display string); null when the node does not answer.
 */
export async function readBalanceWei(address: Address): Promise<bigint | null> {
  const result = await call("eth_getBalance", [address, LATEST_BLOCK_TAG]);
  return typeof result === "string" ? BigInt(result) : null;
}

/** @returns The wallet address as the pool service's Address, or null if malformed. */
export function toAddress(value: string | null): Address | null {
  return value !== null && ADDRESS.test(value) ? (value as Address) : null;
}
