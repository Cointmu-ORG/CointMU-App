// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { isFullNodeMode, syncNodeMode, useNodeMode } from "./node-mode";

afterEach(() => {
  window.systemInfo = undefined;
  useNodeMode.setState({ mode: null });
});

describe("syncNodeMode", () => {
  it("follows main's mode changes after launch", () => {
    window.systemInfo = { nodeMode: "light" } as typeof window.systemInfo;
    let push: (mode: "light" | "full") => void = () => undefined;
    const off = vi.fn();
    window.api = {
      node: {
        onModeChanged: (callback: (mode: "light" | "full") => void) => {
          push = callback;
          return off;
        },
      },
    } as unknown as typeof window.api;

    const stop = syncNodeMode();
    push("full");

    expect(isFullNodeMode()).toBe(true);
    stop();
    expect(off).toHaveBeenCalledOnce();
  });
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
