// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BeaconApi } from "@bridge/beacon";
import {
  useDashboardStaking,
  type DashboardStakingState,
} from "./dashboard-staking.hook";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const NO_INDICES: readonly string[] = [];

function installBeacon(activeValidatorCount: () => Promise<number | null>) {
  const beacon = {
    chainSpec: vi.fn(async () => ({
      slotDurationMs: 6000,
      slotsPerEpoch: 32,
      ejectionBalanceGwei: "16000000000",
      shardCommitteePeriod: 256,
      minWithdrawabilityDelay: 256,
    })),
    activeValidatorCount: vi.fn(activeValidatorCount),
    validatorBalances: vi.fn(async () => []),
  } as Partial<BeaconApi> as BeaconApi;
  window.api = { beacon } as typeof window.api;
}

describe("useDashboardStaking", () => {
  let unmount: () => void = () => {};
  let seen: DashboardStakingState[] = [];

  function Probe(): null {
    seen.push(useDashboardStaking(NO_INDICES));
    return null;
  }

  const mount = async (): Promise<void> => {
    seen = [];
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Probe />));
    unmount = () => act(() => root.unmount());
  };

  afterEach(() => unmount());

  it("starts loading and then shows the network count", async () => {
    installBeacon(async () => 64);

    await mount();

    expect(seen[0]).toEqual({ status: "loading" });
    expect(seen.at(-1)).toEqual({
      status: "ready",
      activeValidators: 64,
      trackedCount: 0,
      trackedBalanceGwei: 0n,
    });
  });

  it("reports a failed read as an error", async () => {
    installBeacon(async () => {
      throw new Error("no CointMU beacon server passed the chain checks");
    });

    await mount();

    expect(seen.at(-1)).toEqual({ status: "error" });
  });
});
