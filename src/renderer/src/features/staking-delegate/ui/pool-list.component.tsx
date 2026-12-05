import { useMemo, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import {
  MockBadge,
  PoolStatus,
  PoolStatusBadge,
  formatBps,
  poolBadgeOf,
  type Address,
} from "@/entities/staking-pool";
import type { PoolRow } from "../model/pool-data.hook";
import { Card, TbaChip } from "@/shared/ui";
import { formatCmu } from "@/shared/lib";

interface PoolListProps {
  pools: readonly PoolRow[];
  onOpen: (pool: Address) => void;
}

/** Biggest pools first; ties by name so the order never jumps. */
const byStake = ({ info: a }: PoolRow, { info: b }: PoolRow): number =>
  a.totalAssets === b.totalAssets
    ? a.name.localeCompare(b.name)
    : a.totalAssets > b.totalAssets
      ? -1
      : 1;

/**
 * Delegate / Pool list. Delisted pools are left out. Uptime is not part of
 * the pool contract, so its column says "To be announced".
 * @param props - The pools and what opening one does.
 * @returns The searchable pool table.
 */
export function PoolList({ pools, onOpen }: PoolListProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return pools
      .filter((row) => row.info.status !== PoolStatus.DELISTED)
      .filter(
        (row) => needle === "" || row.info.name.toLowerCase().includes(needle),
      )
      .sort(byStake);
  }, [pools, query]);

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100 dark:border-gray-800">
        <h2 className="text-sm font-bold text-slate-800 dark:text-gray-100">
          {t("staking:pools.title")}
        </h2>
        <MockBadge />
        <label className="ml-auto flex items-center gap-2 rounded-lg border border-slate-200 dark:border-gray-700 px-3 py-1.5 focus-within:ring-2 focus-within:ring-accent">
          <Search className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          <span className="sr-only">{t("staking:pools.search")}</span>
          <input
            type="search"
            value={query}
            placeholder={t("staking:pools.search")}
            onChange={(event) => setQuery(event.target.value)}
            className="bg-transparent text-sm focus:outline-none w-44"
          />
        </label>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[10px] font-semibold tracking-wider uppercase text-slate-400">
            <th className="px-5 py-2.5">{t("staking:pools.pool")}</th>
            <th className="px-3 py-2.5">{t("staking:terms.commission")}</th>
            <th className="px-3 py-2.5">{t("staking:pools.totalStake")}</th>
            <th className="px-3 py-2.5">{t("staking:pools.uptime")}</th>
            <th className="px-5 py-2.5">{t("staking:pools.status")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-gray-800">
          {shown.map(({ info: pool, isReportHeld }) => (
            <tr
              key={pool.pool}
              className="hover:bg-slate-50 dark:hover:bg-gray-800/50"
            >
              <td className="px-5 py-3">
                <button
                  type="button"
                  onClick={() => onOpen(pool.pool)}
                  className="font-semibold text-slate-800 dark:text-gray-100 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded text-left"
                >
                  {pool.name}
                </button>
                <p className="text-xs text-slate-400">
                  {t("staking:pools.validators", {
                    count: pool.stakedValidators,
                  })}
                </p>
              </td>
              <td className="px-3 py-3 tabular-nums">
                {formatBps(pool.commissionBps)}
              </td>
              <td className="px-3 py-3 tabular-nums">
                {formatCmu(pool.totalAssets, 0)} CMU
              </td>
              <td className="px-3 py-3">
                <TbaChip />
              </td>
              <td className="px-5 py-3">
                <PoolStatusBadge badge={poolBadgeOf(pool, isReportHeld)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length === 0 && (
        <p className="px-5 py-8 text-center text-sm text-slate-500">
          {t("staking:pools.empty")}
        </p>
      )}
      <p className="flex items-center gap-2 px-5 py-3 text-xs text-slate-500 border-t border-slate-100 dark:border-gray-800">
        {t("staking:pools.commissionCap")} <TbaChip />
      </p>
    </Card>
  );
}
