import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PoolSummary, Position } from "@/entities/staking-pool";
import { PositionCard } from "./position-card.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}(${Object.values(options).join("|")})` : key,
    i18n: { language: "en" },
  }),
}));

const CMU = 10n ** 18n;
const POOL = `0x${"a".repeat(40)}` as const;
const SUMMARY: PoolSummary = {
  name: "Nusantara Stake",
  operator: POOL,
  commissionBps: 500,
  pendingCommissionBps: 0,
  pendingCommissionEta: 0,
  totalAssets: 182_400n * CMU,
  totalShares: 180_000n * CMU,
  minDeposit: 0n,
  bufferedAssets: 0n,
  reservedAssets: 0n,
  pendingWithdrawalAssets: 0n,
  clBalanceGwei: 0n,
  stakedValidators: 5,
  pendingValidators: 0,
  exitingValidators: 0,
  lastReportRefSlot: 8_352,
  lastReportTimestamp: 0,
  depositsPaused: false,
  reportsPaused: false,
  isReportHeld: false,
};

describe("PositionCard", () => {
  const position: Position = {
    shares: 288n * CMU,
    assets: 291n * CMU,
    costBasis: 280n * CMU,
    pendingWithdrawalShares: 0n,
    claimableAssets: 0n,
  };

  const card = (recentEarned: bigint): string =>
    renderToStaticMarkup(
      <PositionCard
        summary={SUMMARY}
        position={position}
        recentEarned={recentEarned}
        canAddMore
        onAddMore={() => {}}
        onWithdraw={() => {}}
      />,
    );

  it("shows the last 30 days and the total earned, with no reward claim", () => {
    const html = card(342n * 10n ** 16n);

    expect(html).toContain("staking:position.earnedRecent");
    expect(html).toContain("+3.42 CMU");
    expect(html).toContain("staking:position.totalEarned");
    // Total: position value 291 minus net deposits 280.
    expect(html).toContain("+11.00 CMU");
    expect(html).not.toContain("tickets.claim");
    expect(html).not.toContain("nclaimed");
  });

  it("keeps a small 30-day figure visible and marks a loss", () => {
    expect(card(894n * 10n ** 12n)).toContain("+0.000894 CMU");
    expect(card(-5n * CMU)).toContain("-5.00 CMU");
  });

  it("turns Add more off when the pool can't take deposits", () => {
    const html = renderToStaticMarkup(
      <PositionCard
        summary={SUMMARY}
        position={position}
        recentEarned={0n}
        canAddMore={false}
        onAddMore={() => {}}
        onWithdraw={() => {}}
      />,
    );

    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>staking:position\.addMore/,
    );
  });
});
