import { describe, expect, it } from "vitest";
import {
  AccountCheckOutcome,
  CrossCheckKind,
  type AccountCrossCheck,
} from "@bridge/types";
import { decideSendCheck, SendCheckDecision } from "./send-cross-check";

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

describe("decideSendCheck", () => {
  it("sends when both gateways agree", () => {
    expect(decideSendCheck(AGREE, false)).toBe(SendCheckDecision.SEND);
  });

  it("sends on the local node, where there is nothing to check", () => {
    expect(decideSendCheck(null, false)).toBe(SendCheckDecision.SEND);
  });

  it("stops the send on a mismatch", () => {
    expect(decideSendCheck(MISMATCH, false)).toBe(
      SendCheckDecision.STOP_MISMATCH,
    );
  });

  it("stops the send on a mismatch even after an unchecked warning", () => {
    expect(decideSendCheck(MISMATCH, true)).toBe(
      SendCheckDecision.STOP_MISMATCH,
    );
  });

  it("warns first when no second gateway could check", () => {
    expect(decideSendCheck(UNCHECKED, false)).toBe(
      SendCheckDecision.WARN_UNCHECKED,
    );
  });

  it("sends anyway once the user saw the unchecked warning", () => {
    expect(decideSendCheck(UNCHECKED, true)).toBe(SendCheckDecision.SEND);
  });
});
