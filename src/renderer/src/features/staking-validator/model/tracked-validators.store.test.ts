import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_TRACKED_VALIDATORS,
  parseValidatorIndex,
  useTrackedValidators,
} from "./tracked-validators.store";

describe("parseValidatorIndex", () => {
  it.each([
    ["0", "0"],
    [" 58 ", "58"],
    ["63", "63"],
  ])("reads %j", (text, index) => {
    expect(parseValidatorIndex(text)).toBe(index);
  });

  it.each(["", "-1", "01", "1.5", "0x3a", "abc"])("rejects %j", (text) => {
    expect(parseValidatorIndex(text)).toBeNull();
  });
});

describe("useTrackedValidators", () => {
  beforeEach(() => useTrackedValidators.setState({ indices: [] }));

  it("tracks each index once and untracks it", () => {
    const { track, untrack } = useTrackedValidators.getState();

    expect(track("58")).toBe(true);
    expect(track("58")).toBe(false);
    expect(track("x")).toBe(false);
    untrack("58");

    expect(useTrackedValidators.getState().indices).toEqual([]);
  });

  it("stops at the limit", () => {
    const { track } = useTrackedValidators.getState();
    for (let i = 0; i < MAX_TRACKED_VALIDATORS; i += 1) track(String(i));

    expect(track("63")).toBe(false);
    expect(useTrackedValidators.getState().indices).toHaveLength(
      MAX_TRACKED_VALIDATORS,
    );
  });
});
