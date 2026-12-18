import { describe, expect, it } from "vitest";
import { extensionBalanceText } from "./extensionBalance";

describe("extensionBalanceText", () => {
  it("shows the balance the server answered", () => {
    expect(extensionBalanceText("0xde0b6b3a7640000")).toBe("1.0000");
    expect(extensionBalanceText("0x0")).toBe("0.0000");
  });

  it("shows a dash, not zero funds, when no server answered", () => {
    expect(extensionBalanceText(null)).toBe("—");
  });
});
