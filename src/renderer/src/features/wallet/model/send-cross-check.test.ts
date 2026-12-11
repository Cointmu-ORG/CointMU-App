import { describe, expect, it } from "vitest";
import {
  AccountCheckOutcome,
  CrossCheckKind,
  type AccountCrossCheck,
} from "@bridge/types";
import {
  decideFirstSend,
  decideSendAfterWarning,
  SendCheckDecision,
} from "./send-cross-check";

const AGREE: AccountCrossCheck = { outcome: AccountCheckOutcome.AGREE };
const UNCHECKED: AccountCrossCheck = { outcome: AccountCheckOutcome.UNCHECKED };
const MISMATCH: AccountCrossCheck = {
  outcome: AccountCheckOutcome.MISMATCH,
  mismatch: {
    kind: CrossCheckKind.NONCE,
    selectedId: "gw-1",
    otherId: "gw-2",
    selectedValue: "3",
    otherValue: "4",
    atMs: 1,
  },
};

describe("decideFirstSend", () => {
  it("sends when both gateways agree", () => {
    expect(decideFirstSend(AGREE)).toBe(SendCheckDecision.SEND);
  });

  it("sends on the local node, where there is nothing to check", () => {
    expect(decideFirstSend(null)).toBe(SendCheckDecision.SEND);
  });

  it("stops the send on a mismatch", () => {
    expect(decideFirstSend(MISMATCH)).toBe(SendCheckDecision.STOP_MISMATCH);
  });

  it("warns first when no second gateway could check", () => {
    expect(decideFirstSend(UNCHECKED)).toBe(SendCheckDecision.WARN_UNCHECKED);
  });
});

describe("decideSendAfterWarning", () => {
  it("stops the send on a mismatch even after an unchecked warning", () => {
    expect(decideSendAfterWarning(MISMATCH)).toBe(
      SendCheckDecision.STOP_MISMATCH,
    );
  });

  it("sends anyway once the user saw the unchecked warning", () => {
    expect(decideSendAfterWarning(UNCHECKED)).toBe(SendCheckDecision.SEND);
  });

  it("sends when both gateways agree", () => {
    expect(decideSendAfterWarning(AGREE)).toBe(SendCheckDecision.SEND);
  });
});
