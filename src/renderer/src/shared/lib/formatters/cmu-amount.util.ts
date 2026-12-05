/** CMU has 18 decimals, like ether; consensus amounts are in gwei (9). */
export const CMU_DECIMALS = 18;
export const WEI_PER_GWEI = 10n ** 9n;
const DEFAULT_FRACTION_DIGITS = 2;
const WEI_PER_CMU = 10n ** BigInt(CMU_DECIMALS);
const AMOUNT_INPUT = /^\d+(\.\d+)?$/;
const GROUPING = /\B(?=(\d{3})+(?!\d))/g;

/**
 * Formats a wei amount as CMU with grouped thousands, rounded half up.
 * Exact: no floating point.
 * @param wei - The amount in wei; negative values keep their sign.
 * @param fractionDigits - Decimals to show (default 2).
 * @returns For example "1,024.18".
 */
export function formatCmu(
  wei: bigint,
  fractionDigits: number = DEFAULT_FRACTION_DIGITS,
): string {
  const isNegative = wei < 0n;
  const scale = 10n ** BigInt(fractionDigits);
  const absolute = isNegative ? -wei : wei;
  const scaled = (absolute * scale * 2n + WEI_PER_CMU) / (WEI_PER_CMU * 2n);
  const whole = (scaled / scale).toString().replace(GROUPING, ",");
  const fraction = (scaled % scale).toString().padStart(fractionDigits, "0");
  const body = fractionDigits > 0 ? `${whole}.${fraction}` : whole;
  return isNegative && scaled !== 0n ? `-${body}` : body;
}

/**
 * Like formatCmu, with an explicit + for gains.
 * @returns For example "+0.42" or "-0.19".
 */
export function formatSignedCmu(
  wei: bigint,
  fractionDigits: number = DEFAULT_FRACTION_DIGITS,
): string {
  const text = formatCmu(wei, fractionDigits);
  return wei > 0n ? `+${text}` : text;
}

/** @returns A gwei amount (beacon API) as formatted CMU. */
export function formatGweiAsCmu(gwei: bigint): string {
  return formatCmu(gwei * WEI_PER_GWEI);
}

/**
 * Parses what a user typed into an amount field.
 * @param input - Digits with an optional dot and decimals; commas are not
 *   accepted, so "1,5" cannot be read two ways.
 * @returns The amount in wei, or null when the text is not a plain decimal
 *   or has more than 18 decimals.
 */
export function parseCmu(input: string): bigint | null {
  const text = input.trim();
  if (!AMOUNT_INPUT.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > CMU_DECIMALS) return null;
  return (
    BigInt(whole) * WEI_PER_CMU + BigInt(fraction.padEnd(CMU_DECIMALS, "0"))
  );
}

/**
 * @param wei - An amount in wei.
 * @returns It as a plain decimal string for an input field, no grouping,
 *   trailing zeros dropped.
 */
export function cmuInputValue(wei: bigint): string {
  const whole = wei / WEI_PER_CMU;
  const fraction = (wei % WEI_PER_CMU)
    .toString()
    .padStart(CMU_DECIMALS, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}
