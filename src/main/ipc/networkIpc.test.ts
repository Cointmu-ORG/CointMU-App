import { afterEach, describe, expect, it, vi } from "vitest";

const handlers = new Map<string, () => unknown>();
vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: () => unknown) =>
      handlers.set(channel, handler),
  },
}));

const { setActiveProfile } = await import("../network/activeNetwork");
const { DEVNET, MAINNET } = await import("../network/networkProfiles");
const { registerNetworkHandlers } = await import("./networkIpc");

afterEach(() => setActiveProfile({ ...MAINNET, endpoints: [] }));

describe("network:getGenesisConfig", () => {
  it("reports the active profile's chain id, not a bundled genesis", () => {
    setActiveProfile({ ...DEVNET, endpoints: [] });
    registerNetworkHandlers();

    const answer = handlers.get("network:getGenesisConfig")?.();

    expect(answer).toEqual({ config: { chainId: 19129 } });
  });
});
