import { describe, expect, it, vi } from "vitest";
import { fetchHashrate, fetchMiningStatus } from "@/shared/api/rpc.client";
import { useAppStore } from "./useAppStore";

vi.mock("@/shared/api/rpc.client", () => ({
  fetchBlockNumber: vi.fn(() => Promise.resolve(21642)),
  fetchPeerCount: vi.fn(() => Promise.resolve(3)),
  fetchGasPrice: vi.fn(() => Promise.resolve("1")),
  fetchMiningStatus: vi.fn(() => Promise.resolve(null)),
  fetchHashrate: vi.fn(() => Promise.resolve(null)),
  fetchDifficulty: vi.fn(() => Promise.resolve(0)),
  fetchBalance: vi.fn(() => Promise.resolve("1.00")),
  formatBalance: (value: number) => value.toFixed(2),
}));

describe("useAppStore.fetchGlobalStats in the read-only app", () => {
  it("reads chain and balances but never asks for mining or hashrate", async () => {
    await useAppStore.getState().fetchGlobalStats("0xabc", ["0xabc"]);

    expect(useAppStore.getState().isConnected).toBe(true);
    expect(fetchMiningStatus).not.toHaveBeenCalled();
    expect(fetchHashrate).not.toHaveBeenCalled();
  });
});
