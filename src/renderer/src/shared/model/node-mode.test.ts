// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { isFullNodeMode } from "./node-mode";

afterEach(() => {
  window.systemInfo = undefined;
});

describe("isFullNodeMode", () => {
  it("is true only when main reports full mode", () => {
    window.systemInfo = { nodeMode: "full" } as typeof window.systemInfo;

    expect(isFullNodeMode()).toBe(true);
  });

  it.each([{ nodeMode: "light" }, undefined])(
    "is false for light mode or no app info: %j",
    (info) => {
      window.systemInfo = info as typeof window.systemInfo;

      expect(isFullNodeMode()).toBe(false);
    },
  );
});
