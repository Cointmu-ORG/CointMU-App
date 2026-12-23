import { describe, expect, it, vi } from "vitest";
import type { BeaconApi } from "@bridge/beacon";
import { fetchDashboardStaking } from "./dashboard-staking.service";

const SLOT_MS = 6000;
const SLOTS_PER_EPOCH = 32;

function fakeApi(active: number | null): BeaconApi {
  return {
    chainSpec: vi.fn(async () => ({
      slotDurationMs: SLOT_MS,
      slotsPerEpoch: SLOTS_PER_EPOCH,
      ejectionBalanceGwei: "16000000000",
      shardCommitteePeriod: 256,
      minWithdrawabilityDelay: 256,
    })),
    activeValidatorCount: vi.fn(async () => active),
    validatorBalances: vi.fn(async () => [
      { index: "58", balance: "32000001392" },
      { index: "60", balance: "2048000000000" },
    ]),
  } as Partial<BeaconApi> as BeaconApi;
}

describe("fetchDashboardStaking", () => {
  it("sends no balance read without tracked validators", async () => {
    const api = fakeApi(64);

    const staking = await fetchDashboardStaking([], api);

    expect(staking).toEqual({
      activeValidators: 64,
      trackedCount: 0,
      trackedBalanceGwei: 0n,
      epochMs: SLOT_MS * SLOTS_PER_EPOCH,
    });
    expect(api.validatorBalances).not.toHaveBeenCalled();
  });

  it("sums the tracked validators' balances at head", async () => {
    const api = fakeApi(64);

    const staking = await fetchDashboardStaking(["58", "60"], api);

    expect(api.validatorBalances).toHaveBeenCalledWith("head", ["58", "60"]);
    expect(staking.trackedCount).toBe(2);
    expect(staking.trackedBalanceGwei).toBe(2_080_000_001_392n);
  });

  it("passes on a count the gateway refused as null", async () => {
    const staking = await fetchDashboardStaking([], fakeApi(null));

    expect(staking.activeValidators).toBeNull();
  });

  it("rejects when a beacon read fails", async () => {
    const api = fakeApi(64);
    vi.mocked(api.activeValidatorCount).mockRejectedValue(
      new Error("no CointMU beacon server passed the chain checks"),
    );

    await expect(fetchDashboardStaking([], api)).rejects.toThrow(
      "chain checks",
    );
  });
});
