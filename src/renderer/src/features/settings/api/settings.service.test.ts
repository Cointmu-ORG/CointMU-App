import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAllSettings } from "./settings.service";

describe("resetAllSettings", () => {
  const set = vi.fn(async (_key: string, _value: unknown) => undefined);
  const reset = vi.fn(async () => undefined);

  beforeEach(() => {
    set.mockClear();
    reset.mockClear();
    vi.stubGlobal("window", {
      api: { settings: { set }, bootnode: { reset } },
    });
  });

  it("never writes the network object, which would replace the bootnodes", async () => {
    await resetAllSettings();

    const keys = set.mock.calls.map(([key]) => key);
    expect(keys).not.toContain("network");
    expect(keys).not.toContain("network.bootnodes");
    expect(set).toHaveBeenCalledWith("network.listenPort", 30303);
  });

  it("writes no network choice: the app runs one network", async () => {
    await resetAllSettings();

    const keys = set.mock.calls.map(([key]) => key);
    expect(keys).not.toContain("network.network");
    expect(keys).not.toContain("network.customNetworks");
    expect(keys).not.toContain("network.chainId");
    expect(keys).not.toContain("network.rpcEndpoint");
  });

  it("writes setting codes, not labels, and no language", async () => {
    await resetAllSettings();

    const written = Object.fromEntries(set.mock.calls);
    expect(written["general"]).toMatchObject({ currency: "cmu" });
    expect(written["general"]).not.toHaveProperty("language");
    expect(written["appearance"]).toMatchObject({
      theme: "light",
      density: "comfortable",
    });
    expect(written["mining"]).toMatchObject({ intensity: "balanced" });
    expect(written["advanced"]).toMatchObject({ logLevel: "info" });
    expect(written["network.syncMode"]).toBe("snap");
  });

  it("leaves the bootnode channel alone: 1.11 has no node and no handler for it", async () => {
    await resetAllSettings();

    expect(reset).not.toHaveBeenCalled();
  });

  it("fails when a write is refused, instead of reporting a partial reset as done", async () => {
    set.mockRejectedValueOnce(new Error("refused"));

    await expect(resetAllSettings()).rejects.toThrow("refused");
  });
});
