import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivityFeed } from "./activity-feed.component";
import { DashboardStatsGrid } from "./dashboard-stats-grid.component";
import { NetworkHealthPanel } from "./network-health-panel.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/entities/wallet", () => ({ WalletHistoryFilter: () => null }));
vi.mock("@/features/wallet", () => ({ TokenIcon: () => null }));

describe("read-only dashboard stats", () => {
  it("has no mining cards", () => {
    const html = renderToStaticMarkup(
      <DashboardStatsGrid
        isConnected
        hashrateDisplay="—"
        smartContractsCount={0}
      />,
    );

    expect(html).not.toContain("dashboard:statsGrid.yourMining");
    expect(html).not.toContain("dashboard:statsGrid.minedBlocks");
    expect(html).toContain("—");
  });

  it("does not count the blocks this app mined, which would always be 0", () => {
    const props = {
      isConnected: true,
      blockDisplay: "1",
      peerDisplay: "1",
      difficultyDisplay: "0",
      gasDisplay: "1",
      blocksPastHour: 0,
      sparklineData: [0, 1],
    };

    const html = renderToStaticMarkup(<NetworkHealthPanel {...props} />);

    expect(html).not.toContain("dashboard:networkHealth.blocksPastHour");
  });

  it("does not ask the user to mine when there is no activity", () => {
    const html = renderToStaticMarkup(
      <ActivityFeed
        isConnected
        activity={[]}
        pageItems={[]}
        currentPage={1}
        totalPages={1}
        onPageChange={vi.fn()}
        accounts={[]}
        historyFilter="all"
        onFilterChange={vi.fn()}
      />,
    );

    expect(html).toContain("dashboard:activityFeed.noActivity");
    expect(html).not.toContain("dashboard:activityFeed.startMining");
  });
});
