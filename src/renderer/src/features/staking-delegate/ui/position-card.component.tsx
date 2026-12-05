import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  formatPoolShare,
  rewardsEarned,
  type Position,
  type PoolSummary,
} from "@/entities/staking-pool";
import { Button } from "@/shared/ui";
import { formatCmu, formatSignedCmu } from "@/shared/lib";

interface PositionCardProps {
  summary: PoolSummary;
  position: Position;
  /** recentRewardsEarned: change in share value over the last 30 days. */
  recentEarned: bigint;
  canAddMore: boolean;
  onAddMore: () => void;
  onWithdraw: () => void;
}

/**
 * My position hero. Rewards grow the share value, so both reward figures are
 * information only and there is no reward claim: "Earned last 30 days" is
 * the change in share value over that period, "Total earned" is the position
 * value minus net deposits.
 * @param props - The pool summary, position and actions.
 * @returns The hero card.
 */
export function PositionCard({
  summary,
  position,
  recentEarned,
  canAddMore,
  onAddMore,
  onWithdraw,
}: PositionCardProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const totalEarned = rewardsEarned(position);
  const tone = (amount: bigint): string =>
    amount < 0n ? "text-red-300" : "text-emerald-300";
  return (
    <section className="rounded-2xl bg-gradient-to-br from-slate-800 to-slate-950 p-7 text-white">
      <p className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
        {t("staking:position.title", { pool: summary.name })}
      </p>
      <p className="mt-2 text-4xl font-bold tabular-nums">
        {formatCmu(position.assets)}
        <span className="ml-2 text-base font-semibold text-white/60">CMU</span>
      </p>
      <dl className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-4 max-w-3xl">
        <div>
          <dt className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
            {t("staking:position.earnedRecent")}
          </dt>
          <dd
            className={`mt-1 font-semibold tabular-nums ${tone(recentEarned)}`}
          >
            {formatSignedCmu(recentEarned)} CMU
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
            {t("staking:position.totalEarned")}
          </dt>
          <dd
            className={`mt-1 font-semibold tabular-nums ${tone(totalEarned)}`}
          >
            {formatSignedCmu(totalEarned)} CMU
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
            {t("staking:position.netDeposits")}
          </dt>
          <dd className="mt-1 font-semibold tabular-nums">
            {formatCmu(position.costBasis)} CMU
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
            {t("staking:position.share")}
          </dt>
          <dd className="mt-1 font-semibold tabular-nums">
            {formatPoolShare(position.shares, summary.totalShares)}
          </dd>
        </div>
      </dl>
      <p className="mt-4 text-xs text-white/60">
        {t("staking:position.rewardsHint")}
      </p>
      <div className="mt-5 flex gap-3">
        <Button onClick={onAddMore} disabled={!canAddMore}>
          {t("staking:position.addMore")}
        </Button>
        <Button
          variant="ghost"
          onClick={onWithdraw}
          disabled={position.shares === 0n}
        >
          {t("staking:position.withdraw")}
        </Button>
      </div>
    </section>
  );
}
