// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BeaconApi } from "@bridge/beacon";
import { DashboardKpis } from "./dashboard-kpis.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type SystemInfo = NonNullable<Window["systemInfo"]>;

describe("DashboardKpis", () => {
  let unmount: () => void = () => {};
  const beacon = {
    chainSpec: vi.fn(async () => ({
      slotDurationMs: 6000,
      slotsPerEpoch: 32,
      ejectionBalanceGwei: "16000000000",
      shardCommitteePeriod: 256,
      minWithdrawabilityDelay: 256,
    })),
    activeValidatorCount: vi.fn(async () => 64),
    validatorBalances: vi.fn(async () => []),
  } as Partial<BeaconApi> as BeaconApi;

  const render = async (isStakingAvailable: boolean): Promise<string> => {
    window.systemInfo = { isStakingAvailable } as SystemInfo;
    window.api = { beacon } as typeof window.api;
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <DashboardKpis
          isConnected
          blockTimeSeconds={6}
          sampledBlockCount={10}
          peerDisplay="5"
          smartContractsCount={1}
        />,
      ),
    );
    unmount = () => act(() => root.unmount());
    return container.textContent ?? "";
  };

  afterEach(() => {
    unmount();
    vi.clearAllMocks();
    window.systemInfo = undefined;
  });

  it("asks the beacon nothing where Staking is unavailable", async () => {
    const text = await render(false);

    expect(text).toContain("dashboard:statsGrid.blockTime");
    expect(beacon.activeValidatorCount).not.toHaveBeenCalled();
  });

  it("shows the staking tiles where Staking is available", async () => {
    const text = await render(true);

    expect(text).toContain("dashboard:statsGrid.activeValidators64");
    expect(text).not.toContain("dashboard:statsGrid.blockTime");
  });
});
