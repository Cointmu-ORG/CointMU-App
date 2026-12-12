import { afterEach, describe, expect, it } from "vitest";
import { findInvalidSetting } from "../store/settingRules";
import { getNodeMode, loadNodeMode, NodeMode } from "./nodeMode";

/** A store holding only `node.mode`, as electron-store returns it. */
function storeWith(mode: unknown): { get: (key: string) => unknown } {
  return { get: (key) => (key === "node.mode" ? mode : undefined) };
}

afterEach(() => {
  loadNodeMode(storeWith(undefined));
});

describe("getNodeMode", () => {
  it("is light before the store is read", () => {
    expect(getNodeMode()).toBe(NodeMode.LIGHT);
  });

  it("is light when node.mode is unset", () => {
    loadNodeMode(storeWith(undefined));

    expect(getNodeMode()).toBe(NodeMode.LIGHT);
  });

  it("is full when node.mode is full", () => {
    loadNodeMode(storeWith(NodeMode.FULL));

    expect(getNodeMode()).toBe(NodeMode.FULL);
  });

  it("falls back to light for an invalid value", () => {
    loadNodeMode(storeWith("fast"));

    expect(getNodeMode()).toBe(NodeMode.LIGHT);
  });
});

describe("node.mode setting rule", () => {
  it("refuses a value that is not a node mode", () => {
    expect(findInvalidSetting("node.mode", "fast")).toBe("node.mode");
  });

  it("accepts full", () => {
    expect(findInvalidSetting("node.mode", NodeMode.FULL)).toBeNull();
  });
});
