import { AccountCheckOutcome, type AccountCrossCheck } from "@bridge/types";

export const SendCheckDecision = {
  SEND: "send",
  /** Two gateways disagreed: nothing is sent; Send again checks once more. */
  STOP_MISMATCH: "stop-mismatch",
  /** No second gateway could check: warn once, then the user may send. */
  WARN_UNCHECKED: "warn-unchecked",
} as const;

export type SendCheckDecision =
  (typeof SendCheckDecision)[keyof typeof SendCheckDecision];

const isMismatch = (check: AccountCrossCheck | null): boolean =>
  check?.outcome === AccountCheckOutcome.MISMATCH;

/**
 * What a send does after the two-gateway check (design 1.3), before the user
 * has seen the unchecked warning in this open send modal.
 * @param check - The check's answer; null on the local node.
 * @returns Send, stop on a mismatch, or warn that it could not be checked.
 */
export function decideFirstSend(
  check: AccountCrossCheck | null,
): SendCheckDecision {
  if (isMismatch(check)) return SendCheckDecision.STOP_MISMATCH;
  return check?.outcome === AccountCheckOutcome.UNCHECKED
    ? SendCheckDecision.WARN_UNCHECKED
    : SendCheckDecision.SEND;
}

/**
 * The same, once the user has seen the unchecked warning: an unchecked send
 * goes ahead, a mismatch still stops it.
 * @param check - The check's answer; null on the local node.
 * @returns Send, or stop on a mismatch.
 */
export function decideSendAfterWarning(
  check: AccountCrossCheck | null,
): SendCheckDecision {
  return isMismatch(check)
    ? SendCheckDecision.STOP_MISMATCH
    : SendCheckDecision.SEND;
}
