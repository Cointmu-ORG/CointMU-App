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
        getMode: () => new Promise(() => undefined),
      },
    } as unknown as typeof window.api;

    const stop = syncNodeMode();
    push("full");

    expect(isFullNodeMode()).toBe(true);
    stop();
    expect(off).toHaveBeenCalledOnce();
  });

  it("reads main's live mode over the launch one", async () => {
    window.systemInfo = { nodeMode: "full" } as typeof window.systemInfo;
    window.api = {
      node: {
        onModeChanged: () => () => undefined,
        getMode: async () => "light",
      },
    } as unknown as typeof window.api;

    syncNodeMode();

    await vi.waitFor(() => expect(isFullNodeMode()).toBe(false));
  });

  it("keeps a pushed change that arrived before the read", async () => {
    let push: (mode: "light" | "full") => void = () => undefined;
    let answer: (mode: "light" | "full") => void = () => undefined;
    window.api = {
      node: {
        onModeChanged: (callback: (mode: "light" | "full") => void) => {
          push = callback;
          return () => undefined;
        },
        getMode: () => new Promise((resolve) => (answer = resolve)),
      },
    } as unknown as typeof window.api;

    syncNodeMode();
    push("full");
    answer("light");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(isFullNodeMode()).toBe(true);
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
