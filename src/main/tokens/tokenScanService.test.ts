import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppStore } from "../store/appStore";

const URL_A = "http://rpc-a.test.invalid:8585";
const SEVERAL_STEPS_MS = 50;

vi.mock("electron", () => ({
  app: { getPath: () => "/nonexistent" },
  BrowserWindow: { getAllWindows: () => [] },
}));
vi.mock("electron-store", () => ({
  default: class {
    get(): undefined {
      return undefined;
    }
    set(): void {}
  },
}));
// Every pause is short, so a few steps run within one test.
vi.mock("node:timers/promises", () => ({
  setTimeout: () => new Promise((resolve) => setTimeout(resolve, 1)),
}));

const store = {
  get: () => [{ address: "0x1111111111111111111111111111111111111111" }],
  onDidChange: () => () => undefined,
} as unknown as AppStore;

describe("token scan logging", () => {
  const warn = vi.spyOn(console, "warn");
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.resetModules();
    warn.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function failedStepLogs(): Promise<unknown[][]> {
    const { startTokenScan, stopTokenScan } =
      await import("./tokenScanService");
    const scan = startTokenScan(store);
    await new Promise((resolve) => setTimeout(resolve, SEVERAL_STEPS_MS));
    stopTokenScan();
    await scan;
    return warn.mock.calls.filter(([message]) =>
      String(message).startsWith("[tokens]"),
    );
  }

  it("does not log every step while no server answers", async () => {
    vi.stubEnv("MAIN_VITE_LEGACY_RPC_URLS", "");

    expect(await failedStepLogs()).toEqual([]);
  });

  it("still logs a step that fails while a server answers", async () => {
    vi.stubEnv("MAIN_VITE_LEGACY_RPC_URLS", URL_A);
    fetchMock.mockImplementation(async () => new Response("{}"));

    expect((await failedStepLogs()).length).toBeGreaterThan(0);
  });
});
