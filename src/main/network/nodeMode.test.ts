import { describe, expect, it } from "vitest";
import { getNodeMode, NodeMode } from "./nodeMode";

describe("getNodeMode", () => {
  it("is light until full mode lands (design 1.5)", () => {
    expect(getNodeMode()).toBe(NodeMode.LIGHT);
  });
});
