import { type JSX } from "react";
import { useTranslation } from "react-i18next";
import { Grid, Globe, Link } from "lucide-react";
import { PrivateAmount } from "@/shared/ui";

interface DashboardStatsGridProps {
  isConnected: boolean;
  minedBlocksCount: number;
  hashrateDisplay: string;
  smartContractsCount: number;
}

/**
 * Three-column KPI grid: mined blocks over the last day, the network
 * hashrate, and deployed smart contracts. 1.11 does not mine, so the old
 * mining status card is gone.
 * @param props - Connection state and the formatted KPI display values.
 * @returns The rendered dashboard stats grid.
 */
function DashboardStatsGrid({
  isConnected,
  minedBlocksCount,
  hashrateDisplay,
  smartContractsCount,
}: DashboardStatsGridProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="grid grid-cols-3 gap-5">
      <div className="rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 p-5">
        <div className="flex items-center gap-2 mb-3">
          <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-gray-800 flex items-center justify-center">
            <Grid className="text-emerald-500 w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-medium text-slate-500">
            {t("dashboard:statsGrid.minedBlocks")}
          </span>
        </div>
        <p className="text-2xl font-bold text-slate-800 dark:text-gray-100 tracking-tight">
          {isConnected ? minedBlocksCount : "0"}
        </p>
        <p className="text-xs text-slate-400 mt-1">
          {isConnected ? (
            <>
              <PrivateAmount>{`+${minedBlocksCount * 2}`}</PrivateAmount>
              {` CMU ${t("dashboard:statsGrid.rewards")}`}
            </>
          ) : (
            "--"
          )}
        </p>
      </div>

      <div className="rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 p-5">
        <div className="flex items-center gap-2 mb-3">
          <div className="w-7 h-7 rounded-lg bg-violet-50 dark:bg-gray-800 flex items-center justify-center">
            <Globe className="text-violet-500 w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-medium text-slate-500">
            {t("dashboard:statsGrid.networkHashrate")}
          </span>
        </div>
        <p className="text-2xl font-bold text-slate-800 dark:text-gray-100 tracking-tight">
          {hashrateDisplay}
        </p>
        <p className="text-xs text-slate-400 mt-1">
          {isConnected ? t("dashboard:statsGrid.realTimeRpc") : "--"}
        </p>
      </div>

      <div className="rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 p-5">
        <div className="flex items-center gap-2 mb-3">
          <div className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-gray-800 flex items-center justify-center">
            <Link className="text-amber-500 w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-medium text-slate-500">
            {t("dashboard:statsGrid.smartContracts")}
          </span>
        </div>
        <p className="text-2xl font-bold text-slate-800 dark:text-gray-100 tracking-tight">
          {isConnected ? smartContractsCount : "0"}
        </p>
        <p className="text-xs text-slate-400 mt-1">
          {isConnected
            ? `${smartContractsCount} ${t("dashboard:statsGrid.deployedByYou")}`
            : "--"}
        </p>
      </div>
    </div>
  );
}

export { DashboardStatsGrid };
export type { DashboardStatsGridProps };
