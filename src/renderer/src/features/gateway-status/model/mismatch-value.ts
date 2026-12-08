import { formatEther } from "ethers";
import { CrossCheckKind } from "@bridge/types";

const HASH_IN_TEXT = /0x[0-9a-f]{64}/gi;
/** "0x" plus four hex digits. */
const HASH_HEAD_CHARS = 6;
const HASH_TAIL_CHARS = 4;
const DECIMAL_INTEGER = /^\d+$/;
const NATIVE_SYMBOL = "CMU";

const shortHash = (hash: string): string =>
  `${hash.slice(0, HASH_HEAD_CHARS)}…${hash.slice(-HASH_TAIL_CHARS)}`;

/**
 * A cross-check value as the mismatch banner shows it.
 * @param kind - What the two gateways were compared on.
 * @param value - The value main sent: hash, `epoch:root`, nonce or wei.
 * @returns The short text and the full value (for the title attribute).
 */
export function formatMismatchValue(
  kind: CrossCheckKind,
  value: string,
): { text: string; full: string } {
  if (kind === CrossCheckKind.BALANCE && DECIMAL_INTEGER.test(value)) {
    return {
      text: `${formatEther(BigInt(value))} ${NATIVE_SYMBOL}`,
      full: value,
    };
  }
  return { text: value.replace(HASH_IN_TEXT, shortHash), full: value };
}
