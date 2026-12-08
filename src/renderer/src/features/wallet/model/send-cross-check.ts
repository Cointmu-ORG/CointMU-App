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

/**
 * What a send does after the two-gateway check (design 1.3).
 * @param check - The check's answer; null on the local node.
 * @param isUncheckedAcknowledged - The user already saw the unchecked warning
 *   in this open send modal.
 * @returns Send, stop on a mismatch, or warn that it could not be checked.
 */
export function decideSendCheck(
  check: AccountCrossCheck | null,
  isUncheckedAcknowledged: boolean,
): SendCheckDecision {
  if (check === null) return SendCheckDecision.SEND;
  switch (check.outcome) {
    case AccountCheckOutcome.MISMATCH:
      return SendCheckDecision.STOP_MISMATCH;
    case AccountCheckOutcome.UNCHECKED:
      return isUncheckedAcknowledged
        ? SendCheckDecision.SEND
        : SendCheckDecision.WARN_UNCHECKED;
    default:
      return SendCheckDecision.SEND;
  }
}
