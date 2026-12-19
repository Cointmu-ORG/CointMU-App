import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ADDRESS = "0x1111111111111111111111111111111111111111";
const URL_A = "http://rpc-a.test.invalid:8585";

describe("the app-wide server client", () => {
  const warn = vi.spyOn(console, "warn");
  const error = vi.spyOn(console, "error");
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    // The client is a module singleton: each test builds its own.
    vi.resetModules();
    warn.mockReset();
    error.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("names the missing build variable once when the build has no servers", async () => {
    vi.stubEnv("MAIN_VITE_LEGACY_RPC_URLS", "");
    const { getServerRpc } = await import("./serverRpc");

    getServerRpc();
    getServerRpc();

    const hints = warn.mock.calls.filter(([message]) =>
      String(message).includes("MAIN_VITE_LEGACY_RPC_URLS"),
    );
    expect(hints).toHaveLength(1);
  });

  it("does not log every wallet poll while no server answers", async () => {
    vi.stubEnv("MAIN_VITE_LEGACY_RPC_URLS", "");
    const { scanWalletActivity, fetchNetworkInsights } =
      await import("../wallet/activityScanner");

    for (let i = 0; i < 3; i++) {
      expect(await scanWalletActivity([ADDRESS])).toEqual([]);
      expect(await fetchNetworkInsights()).toMatchObject({ isOnline: false });
    }

    expect(error).not.toHaveBeenCalled();
  });

  it("still logs a scan that fails while a server answers", async () => {
    vi.stubEnv("MAIN_VITE_LEGACY_RPC_URLS", URL_A);
    fetchMock.mockImplementation(async () => new Response("{}"));
    const { scanWalletActivity } = await import("../wallet/activityScanner");

    expect(await scanWalletActivity([ADDRESS])).toEqual([]);

    expect(error).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});
