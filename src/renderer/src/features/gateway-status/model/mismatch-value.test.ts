import { describe, expect, it } from "vitest";
import { CrossCheckKind } from "@bridge/types";
import { formatMismatchValue } from "./mismatch-value";

const HASH = `0x${"0f".repeat(32)}`;

describe("formatMismatchValue", () => {
  it("shortens a block hash and keeps the full one", () => {
    expect(formatMismatchValue(CrossCheckKind.FINALIZED_BLOCK, HASH)).toEqual({
      text: "0x0f0f…0f0f",
      full: HASH,
    });
  });

  it("keeps the epoch of a checkpoint and shortens its root", () => {
    expect(
      formatMismatchValue(CrossCheckKind.FINALITY_CHECKPOINT, `12:${HASH}`),
    ).toEqual({ text: "12:0x0f0f…0f0f", full: `12:${HASH}` });
  });

  it("shows a balance in CMU", () => {
    expect(
      formatMismatchValue(CrossCheckKind.BALANCE, "1500000000000000000").text,
    ).toBe("1.5 CMU");
  });

  it("shows a nonce as it is", () => {
    expect(formatMismatchValue(CrossCheckKind.NONCE, "7").text).toBe("7");
  });

  it("shows a balance that is not a number as it is", () => {
    expect(formatMismatchValue(CrossCheckKind.BALANCE, "n/a").text).toBe("n/a");
  });
});
