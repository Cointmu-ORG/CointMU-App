import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import type { PoolEventRecord } from "@/entities/staking-pool";
import { Card } from "@/shared/ui";
import { formatCmu, formatSignedCmu } from "@/shared/lib";
import { formatEventTime } from "../model/format-date";

interface RewardActivityProps {
  events: readonly PoolEventRecord[];
  /** The account's shares now; report rows are its part of each change. */
  shares: bigint;
}

interface ActivityRow {
  readonly key: string;
  readonly label: string;
  readonly amount: string;
  readonly timestamp: number;
}

/**
 * "Rewards and activity": share value changes per report, deposits and
 * withdrawals. There is no reward claim row: rewards stay in the stake.
 * @param props - The pool events and the account's shares.
 * @returns The activity card.
 */
export function RewardActivity({
  events,
  shares,
}: RewardActivityProps): JSX.Element {
  const { t, i18n } = useTranslation(["staking"]);
  const rows = events.flatMap((event, i): ActivityRow[] => {
    const base = {
      key: `${event.kind}-${event.timestamp}-${i}`,
      timestamp: event.timestamp,
    };
    switch (event.kind) {
      case "ReportApplied":
        if (event.totalShares === 0n) return [];
        return [
          {
            ...base,
            label: t("staking:activity.report", { slot: event.refSlot }),
            amount: formatSignedCmu(
              (event.rewards * shares) / event.totalShares,
            ),
          },
        ];
      case "Deposited":
        return [
          {
            ...base,
            label: t("staking:activity.deposited"),
            amount: formatCmu(event.assets),
          },
        ];
      case "WithdrawalRequested":
        return [
          {
            ...base,
            label: t("staking:activity.requested", {
              id: event.requestId.toString(),
            }),
            amount: formatCmu(event.maxAssets),
          },
        ];
      case "WithdrawalClaimed":
        return [
          {
            ...base,
            label: t("staking:activity.claimed", {
              id: event.requestId.toString(),
            }),
            amount: formatCmu(event.assets),
          },
        ];
      default:
        return [];
    }
  });
  return (
    <Card padding="sm">
      <h3 className="text-sm font-bold text-slate-800 dark:text-gray-100 mb-1">
        {t("staking:activity.title")}
      </h3>
      <p className="text-xs text-slate-500 dark:text-gray-400 mb-3">
        {t("staking:activity.estimateHint")}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">{t("staking:activity.empty")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-gray-800">
          {rows.map((row) => (
            <li
              key={row.key}
              className="flex items-center justify-between gap-3 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium text-slate-700 dark:text-gray-200 truncate">
                  {row.label}
                </p>
                <p className="text-xs text-slate-400">
                  {formatEventTime(row.timestamp, i18n.language)}
                </p>
              </div>
              <span className="tabular-nums font-semibold">
                {row.amount} CMU
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
