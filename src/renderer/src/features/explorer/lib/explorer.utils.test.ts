import { describe, expect, it } from "vitest";
import { isProofOfWorkBlock } from "./explorer.utils";

describe("isProofOfWorkBlock", () => {
  it("is true for a block mined before the PoS switch", () => {
    expect(isProofOfWorkBlock("0x2a3f1c")).toBe(true);
  });

  it("is false for a PoS block and for a missing or malformed value", () => {
    expect(isProofOfWorkBlock("0x0")).toBe(false);
    expect(isProofOfWorkBlock(undefined)).toBe(false);
    expect(isProofOfWorkBlock("0xzz")).toBe(false);
  });
});
