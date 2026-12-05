import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { formatBps, type PoolSummary } from "@/entities/staking-pool";
import { Card, DotPill, TbaChip } from "@/shared/ui";
import { formatCmu } from "@/shared/lib";

/**
 * Pool terms and validators. Rewards are part of the stake value; minimum
 * deposit (D1), the commission cap (D2) and exit timing (D13) are not decided.
 * @param props - The pool summary.
 * @returns The terms card.
 */
export function PoolTerms({ summary }: { summary: PoolSummary }): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const rows = [
    {
      key: "commission",
      label: t("staking:terms.commission"),
      value: formatBps(summary.commissionBps),
      note: (
        <span className="inline-flex items-center gap-1.5">
          {t("staking:terms.cap")} <TbaChip />
        </span>
      ),
    },
    {
      key: "min",
      label: t("staking:terms.minDeposit"),
      value: <TbaChip />,
      note: null,
    },
    {
      key: "rewards",
      label: t("staking:terms.rewards"),
      value: t("staking:terms.rewardsValue"),
      note: t("staking:terms.rewardsNote"),
    },
    {
      key: "exit",
      label: t("staking:terms.exitTime"),
      value: <TbaChip />,
      note: t("staking:terms.exitNote"),
    },
  ];
  return (
    <Card padding="sm">
      <h3 className="text-sm font-bold text-slate-800 dark:text-gray-100 mb-3">
        {t("staking:terms.title")}
      </h3>
      <dl className="divide-y divide-slate-100 dark:divide-gray-800 text-sm">
        {rows.map((row) => (
          <div key={row.key} className="py-2.5">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500 dark:text-gray-400">{row.label}</dt>
              <dd className="font-semibold text-slate-800 dark:text-gray-100 text-right">
                {row.value}
              </dd>
            </div>
            {row.note && (
              <p className="mt-1 text-xs text-slate-400">{row.note}</p>
            )}
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-500">
          {t("staking:terms.validators", { count: summary.stakedValidators })}
        </span>
        {summary.pendingValidators > 0 && (
          <DotPill
            size="sm"
            tone="info"
            label={t("staking:terms.pending", {
              count: summary.pendingValidators,
            })}
          />
        )}
        {summary.exitingValidators > 0 && (
          <DotPill
            size="sm"
            tone="warning"
            label={t("staking:terms.exiting", {
              count: summary.exitingValidators,
            })}
          />
        )}
      </div>
      <p className="mt-3 text-xs text-slate-400">
        {t("staking:terms.totalStake", {
          amount: formatCmu(summary.totalAssets, 0),
        })}
      </p>
    </Card>
  );
}
