import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  PoolStatus,
  WithdrawalStatus,
  type ForcedExitState,
  type PoolSummary,
  type Position,
  type WithdrawalRequest,
} from "@/entities/staking-pool";
import { PoolList } from "./pool-list.component";
import { PoolNotices } from "./pool-notices.component";
import { PositionCard } from "./position-card.component";
import { WithdrawalTickets } from "./withdrawal-tickets.component";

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
const NO_EXITS: ForcedExitState = {
  eligibleAt: 0,
  delaySeconds: 0,
  count: 0,
  forcedExiting: 0,
};

const ticket = (id: bigint, status: WithdrawalStatus): WithdrawalRequest => ({
  id,
  owner: POOL,
  status,
  shares: 100n * CMU,
  maxAssets: 200n * CMU,
  assets: status === WithdrawalStatus.PENDING ? 0n : 150n * CMU,
  cumulativeMaxAssets: 6_440n * CMU,
  requestedAt: 1,
  finalizedAt: status === WithdrawalStatus.PENDING ? 0 : 2,
});

describe("PoolNotices", () => {
  const render = (summary: Partial<PoolSummary>, exits = NO_EXITS) =>
    renderToStaticMarkup(
      <PoolNotices
        status={PoolStatus.ACTIVE}
        summary={{ ...SUMMARY, ...summary }}
        heldReport={null}
        forcedExits={exits}
      />,
    );

  it("shows nothing for an open pool", () => {
    expect(render({})).toBe("");
  });

  it("shows report held, paused and forced exits", () => {
    expect(render({ isReportHeld: true })).toContain(
      "staking:notice.heldTitle",
    );
    expect(render({ depositsPaused: true })).toContain(
      "staking:notice.pausedTitle",
    );
    expect(render({}, { ...NO_EXITS, forcedExiting: 2 })).toContain(
      "staking:notice.forcedBody(2)",
    );
  });
});

describe("WithdrawalTickets", () => {
  it("offers Claim only on the finalized ticket", () => {
    const html = renderToStaticMarkup(
      <WithdrawalTickets
        tickets={[
          ticket(12n, WithdrawalStatus.PENDING),
          ticket(9n, WithdrawalStatus.FINALIZED),
          ticket(4n, WithdrawalStatus.CLAIMED),
        ]}
        lastFinalizedCumulative={5_000n * CMU}
        onClaim={() => {}}
      />,
    );

    expect(html.match(/>staking:tickets\.claim</g)).toHaveLength(1);
    expect(html).toContain("staking:tickets.queued");
    expect(html).toContain("staking:tickets.ready");
    expect(html).toContain("staking:tickets.ahead(1,240.00)");
  });
});

describe("PositionCard", () => {
  const position: Position = {
    shares: 288n * CMU,
    assets: 291n * CMU,
    costBasis: 280n * CMU,
    pendingWithdrawalShares: 0n,
    claimableAssets: 0n,
  };

  it("shows rewards earned with no reward claim", () => {
    const html = renderToStaticMarkup(
      <PositionCard
        summary={SUMMARY}
        position={position}
        canAddMore
        onAddMore={() => {}}
        onWithdraw={() => {}}
      />,
    );

    expect(html).toContain("+11.00 CMU");
    expect(html).not.toContain("tickets.claim");
  });

  it("turns Add more off when the pool can't take deposits", () => {
    const html = renderToStaticMarkup(
      <PositionCard
        summary={SUMMARY}
        position={position}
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

describe("PoolList", () => {
  const info = (name: string, status: PoolStatus) => ({
    pool: POOL,
    name,
    operator: POOL,
    commissionBps: 500,
    totalAssets: CMU,
    totalShares: CMU,
    status,
    isDepositsPaused: false,
    stakedValidators: 1,
    createdAt: 0,
  });

  it("marks the list MOCK, hides delisted pools and shows a held report", () => {
    const html = renderToStaticMarkup(
      <PoolList
        pools={[
          {
            info: info("Kopi Validators", PoolStatus.ACTIVE),
            isReportHeld: true,
          },
          {
            info: info("Retired Pool", PoolStatus.DELISTED),
            isReportHeld: false,
          },
        ]}
        onOpen={() => {}}
      />,
    );

    expect(html).toContain("staking:mock.badge");
    expect(html).toContain("staking:pool.badge.reportHeld");
    expect(html).not.toContain("Retired Pool");
  });
});
