import { describe, expect, it } from "vitest";
import { isNewer, parseVersion } from "./versions.js";

describe("parseVersion", () => {
  it("reads a release tag with or without the v", () => {
    expect(parseVersion("v1.17.12")).toEqual([1, 17, 12]);
    expect(parseVersion("26.11.2")).toEqual([26, 11, 2]);
  });

  it("refuses a pre-release or malformed tag", () => {
    expect(() => parseVersion("v26.11.2-rc1")).toThrow(/v26.11.2-rc1/);
    expect(() => parseVersion("nightly")).toThrow(/nightly/);
  });
});

describe("isNewer", () => {
  it("is true only for a higher version", () => {
    expect(isNewer("v1.17.12", "1.17.11")).toBe(true);
    expect(isNewer("26.12.0", "26.11.2")).toBe(true);
    expect(isNewer("1.18.0", "1.17.11")).toBe(true);
  });

  it("is false for the pinned version or an older one", () => {
    expect(isNewer("v1.17.11", "1.17.11")).toBe(false);
    expect(isNewer("1.17.10", "1.17.11")).toBe(false);
    expect(isNewer("26.9.9", "26.11.2")).toBe(false);
  });
});
