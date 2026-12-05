/** CMU has 18 decimals, like ether; consensus amounts are in gwei (9). */
export const CMU_DECIMALS = 18;
export const WEI_PER_GWEI = 10n ** 9n;
const DEFAULT_FRACTION_DIGITS = 2;
const WEI_PER_CMU = 10n ** BigInt(CMU_DECIMALS);
/** Under 0.01 CMU, the default 2 decimals would read "0.00". */
const SMALL_AMOUNT_WEI = WEI_PER_CMU / 100n;
const SMALL_FRACTION_DIGITS = 6;
const SMALLEST_SHOWN = "0.000001";
const AMOUNT_INPUT = /^\d+(\.\d+)?$/;
const GROUPING = /\B(?=(\d{3})+(?!\d))/g;
const TRAILING_ZEROS = /0+$/;

/** Rounds half up to exactly `fractionDigits` decimals; no floating point. */
function formatFixed(wei: bigint, fractionDigits: number): string {
  const isNegative = wei < 0n;
  const scale = 10n ** BigInt(fractionDigits);
  const absolute = isNegative ? -wei : wei;
  const scaled = (absolute * scale * 2n + WEI_PER_CMU) / (WEI_PER_CMU * 2n);
  const whole = (scaled / scale).toString().replace(GROUPING, ",");
  const fraction = (scaled % scale).toString().padStart(fractionDigits, "0");
  const body = fractionDigits > 0 ? `${whole}.${fraction}` : whole;
  return isNegative && scaled !== 0n ? `-${body}` : body;
}

/** A non-zero amount under 0.01 CMU: up to 6 decimals, or a bound below that. */
function formatSmall(wei: bigint): string {
  const precise = formatFixed(wei, SMALL_FRACTION_DIGITS);
  if (/^-?0\.0+$/.test(precise)) {
    return wei < 0n ? `> -${SMALLEST_SHOWN}` : `< ${SMALLEST_SHOWN}`;
  }
  const [whole, fraction] = precise.split(".");
  const trimmed = fraction
    .replace(TRAILING_ZEROS, "")
    .padEnd(DEFAULT_FRACTION_DIGITS, "0");
  return `${whole}.${trimmed}`;
}

/**
 * Formats a wei amount as CMU with grouped thousands, rounded half up.
 * Exact: no floating point.
 * @param wei - The amount in wei; negative values keep their sign.
 * @param fractionDigits - Exact decimals to show. Without it: 2, except a
 *   non-zero amount under 0.01 CMU, which shows up to 6 ("-0.000894"), or
 *   "< 0.000001" / "> -0.000001" when even 6 would round it to zero.
 * @returns For example "1,024.18".
 */
export function formatCmu(wei: bigint, fractionDigits?: number): string {
  if (fractionDigits !== undefined) return formatFixed(wei, fractionDigits);
  const absolute = wei < 0n ? -wei : wei;
  if (absolute === 0n || absolute >= SMALL_AMOUNT_WEI) {
    return formatFixed(wei, DEFAULT_FRACTION_DIGITS);
  }
  return formatSmall(wei);
}

/**
 * Like formatCmu, with an explicit + for gains.
 * @returns For example "+0.42", "-0.19" or "< +0.000001".
 */
export function formatSignedCmu(wei: bigint, fractionDigits?: number): string {
  const text = formatCmu(wei, fractionDigits);
  if (wei <= 0n) return text;
  return text.startsWith("<") ? text.replace("< ", "< +") : `+${text}`;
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
