const WEI_PER_CMU = 1e18;
const BALANCE_DECIMALS = 4;
const UNKNOWN_BALANCE = "—";

/**
 * @param balanceHex - The eth_getBalance answer; null when no server answered.
 * @returns The balance for the extension; a dash when unknown, because zero
 *   would look like lost funds.
 */
export function extensionBalanceText(balanceHex: unknown): string {
  if (typeof balanceHex !== "string" || !balanceHex.startsWith("0x")) {
    return UNKNOWN_BALANCE;
  }
  return (Number(BigInt(balanceHex)) / WEI_PER_CMU).toFixed(BALANCE_DECIMALS);
}
