// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DashboardStakingState } from "@/entities/validator";
import { DashboardStatsGrid } from "./dashboard-stats-grid.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}(${Object.values(options).join("|")})` : key,
    i18n: { language: "en" },
  }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const READY: DashboardStakingState = {
  status: "ready",
  activeValidators: 1234,
  trackedCount: 2,
  trackedBalanceGwei: 64_000_000_000n,
};

describe("DashboardStatsGrid", () => {
  let unmount: () => void = () => {};

  const render = (staking: DashboardStakingState | null): string => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(
        <DashboardStatsGrid
          isConnected
          blockTimeSeconds={6}
          sampledBlockCount={10}
          peerDisplay="5"
          smartContractsCount={1}
          staking={staking}
        />,
      ),
    );
    unmount = () => act(() => root.unmount());
    return container.textContent ?? "";
  };

  afterEach(() => unmount());

  it("keeps block time and peers where Staking is unavailable", () => {
    const text = render(null);

    expect(text).toContain("dashboard:statsGrid.blockTime");
    expect(text).toContain("dashboard:statsGrid.peers");
    expect(text).not.toContain("dashboard:statsGrid.yourValidators");
  });

  it("shows the staking tiles instead once the beacon answers", () => {
    const text = render(READY);

    expect(text).not.toContain("dashboard:statsGrid.blockTime");
    expect(text).not.toContain("dashboard:statsGrid.peers");
    expect(text).toContain("dashboard:statsGrid.yourValidators");
    expect(text).toContain("64.00 CMU");
    expect(text).toContain("dashboard:statsGrid.trackedValidators(2)");
    expect(text).toContain("dashboard:statsGrid.activeValidators");
    expect(text).toContain("1,234");
    expect(text).toContain("dashboard:statsGrid.atHead");
    expect(text).toContain("dashboard:statsGrid.smartContracts");
  });

  it("shows -- and no caption when the gateway refuses the count", () => {
    const text = render({ ...READY, activeValidators: null });

    expect(text).not.toContain("dashboard:statsGrid.atHead");
    expect(text).not.toContain("dashboard:statsGrid.beaconUnavailable");
    expect(text).toContain("dashboard:statsGrid.activeValidators--");
  });

  it("shows -- and the unavailable caption when a read fails", () => {
    const text = render({ status: "error" });

    expect(text).not.toContain("dashboard:statsGrid.blockTime");
    expect(text).toContain("dashboard:statsGrid.yourValidators--");
    expect(text).toContain("dashboard:statsGrid.activeValidators--");
    const captions = text.split("dashboard:statsGrid.beaconUnavailable");
    expect(captions.length - 1).toBe(2);
  });
});
