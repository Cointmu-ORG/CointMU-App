import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DashboardStatsGrid } from "./dashboard-stats-grid.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe("read-only dashboard stats", () => {
  it("has no mining card and no link to the removed Mining page", () => {
    const html = renderToStaticMarkup(
      <DashboardStatsGrid
        isConnected
        minedBlocksCount={2}
        hashrateDisplay="—"
        smartContractsCount={0}
      />,
    );

    expect(html).not.toContain("dashboard:statsGrid.yourMining");
    expect(html).toContain("—");
  });
});
