import { useCallback, useRef } from "react";
import { crossCheckAccount } from "../api/cross-check.service";
import {
  decideFirstSend,
  decideSendAfterWarning,
  SendCheckDecision,
} from "./send-cross-check";

/**
 * The two-gateway check before a send (design 1.3). The "could not
 * double-check" warning is shown once per open send modal; a mismatch stops
 * every send, and Send again checks once more.
 * @returns Checks the sender and says whether the send may go ahead.
 */
export function useSendCrossCheck(): (
  address: string,
) => Promise<SendCheckDecision> {
  const hasSeenWarning = useRef(false);
  return useCallback(async (address: string) => {
    const check = await crossCheckAccount(address);
    const decision = hasSeenWarning.current
      ? decideSendAfterWarning(check)
      : decideFirstSend(check);
    if (decision === SendCheckDecision.WARN_UNCHECKED)
      hasSeenWarning.current = true;
    return decision;
  }, []);
}
