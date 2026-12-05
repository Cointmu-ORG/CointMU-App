import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { Badge, type BadgeTone } from "@/shared/ui";
import { PoolBadge } from "../model/pool-display";

const TONES: Record<PoolBadge, BadgeTone> = {
  [PoolBadge.ACCEPTING]: "success",
  [PoolBadge.DEPOSITS_PAUSED]: "neutral",
  [PoolBadge.REPORT_HELD]: "warning",
  [PoolBadge.CLOSED]: "neutral",
  [PoolBadge.DELISTED]: "neutral",
};

/**
 * @param props - The badge poolBadgeOf picked.
 * @returns The pool status badge: Accepting, Deposits paused, Report held, Closed or Delisted.
 */
export function PoolStatusBadge({ badge }: { badge: PoolBadge }): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const labels: Record<PoolBadge, string> = {
    [PoolBadge.ACCEPTING]: t("staking:pool.badge.accepting"),
    [PoolBadge.DEPOSITS_PAUSED]: t("staking:pool.badge.depositsPaused"),
    [PoolBadge.REPORT_HELD]: t("staking:pool.badge.reportHeld"),
    [PoolBadge.CLOSED]: t("staking:pool.badge.closed"),
    [PoolBadge.DELISTED]: t("staking:pool.badge.delisted"),
  };
  return <Badge tone={TONES[badge]}>{labels[badge]}</Badge>;
}

/**
 * Marks screens whose pool data is simulated, so sample pools are never
 * taken for real ones.
 * @returns The MOCK badge, with its meaning as a tooltip and label.
 */
export function MockBadge(): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <span
      title={t("staking:mock.hint")}
      aria-label={t("staking:mock.hint")}
      className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold tracking-wider text-white bg-fuchsia-700"
    >
      {t("staking:mock.badge")}
    </span>
  );
}
