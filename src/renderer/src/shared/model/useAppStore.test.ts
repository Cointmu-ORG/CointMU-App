import { beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayState } from "@bridge/types";

const rpc = vi.hoisted(() => ({
  fetchBlockNumber: vi.fn(),
  fetchPeerCount: vi.fn(async () => 3),
  fetchGasPrice: vi.fn(async () => "1"),
  fetchFinalizedBlockNumber: vi.fn(async () => 90),
  fetchBalance: vi.fn(async () => "12.50"),
  formatBalance: (value: number) => value.toFixed(2),
}));
vi.mock("@/shared/api/rpc.client", () => rpc);

const { useAppStore } = await import("./useAppStore");
const { useGatewayStatus } = await import("./gateway-status");

const ADDRESS = "0xabc";

async function pollOnce(): Promise<void> {
  await useAppStore.getState().fetchGlobalStats(ADDRESS, [ADDRESS]);
}

describe("fetchGlobalStats when the node stops answering", () => {
  beforeEach(async () => {
    useGatewayStatus.getState().setStatus(null);
    rpc.fetchBlockNumber.mockResolvedValue(100);
    await pollOnce();
    rpc.fetchBlockNumber.mockResolvedValue(null);
  });

  it("keeps the last balances in a gateway session, so they stay visible", async () => {
    useGatewayStatus
      .getState()
      .setStatus({
        state: GatewayState.LOST,
        endpointId: null,
        lastOkAtMs: 1,
        mismatch: null,
      });

    await pollOnce();

    expect(useAppStore.getState().isConnected).toBe(false);
    expect(useAppStore.getState().balance).toBe("12.50");
    expect(useAppStore.getState().balances[ADDRESS]).toBe("12.50");
  });

  it("still shows the placeholder on the local node, as before", async () => {
    await pollOnce();

    expect(useAppStore.getState().balance).toBe("0.00");
    expect(useAppStore.getState().balances[ADDRESS]).toBe("0.00");
  });
});
