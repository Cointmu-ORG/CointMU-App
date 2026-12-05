import { type JSX, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Clock, Link, Users } from "lucide-react";

const BLOCK_TIME_FRACTION_DIGITS = 1;

interface DashboardStatsGridProps {
  isConnected: boolean;
  /** Measured over the recent blocks; null when there are too few. */
  blockTimeSeconds: number | null;
  sampledBlockCount: number;
  peerDisplay: string;
  smartContractsCount: number;
}

interface StatTileProps {
  icon: ReactNode;
  iconClassName: string;
  title: string;
  value: ReactNode;
  caption: string;
}

/**
 * One KPI tile: icon, title, value and a caption line.
 * @param props - The tile content.
 * @returns The tile.
 */
function StatTile({
  icon,
  iconClassName,
  title,
  value,
  caption,
}: StatTileProps): JSX.Element {
  return (
    <div className="rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 p-5">
      <div className="flex items-center gap-2 mb-3">
        <div
          className={`w-7 h-7 rounded-lg flex items-center justify-center ${iconClassName}`}
        >
          {icon}
        </div>
        <span className="text-xs font-medium text-slate-500">{title}</span>
      </div>
      <p className="text-2xl font-bold text-slate-800 dark:text-gray-100 tracking-tight">
        {value}
      </p>
      <p className="text-xs text-slate-400 mt-1">{caption}</p>
    </div>
  );
}

/**
 * Three-column KPI grid: the block time measured over the recent blocks, the
 * connected peers, and the smart contracts the active wallet deployed.
 * @param props - Connection state and the KPI values.
 * @returns The rendered dashboard stats grid.
 */
function DashboardStatsGrid({
  isConnected,
  blockTimeSeconds,
  sampledBlockCount,
  peerDisplay,
  smartContractsCount,
}: DashboardStatsGridProps): JSX.Element {
  const { t, i18n } = useTranslation();
  const blockTimeDisplay =
    blockTimeSeconds === null
      ? "--"
      : t("dashboard:statsGrid.seconds", {
          value: blockTimeSeconds.toLocaleString(i18n.language, {
            maximumFractionDigits: BLOCK_TIME_FRACTION_DIGITS,
          }),
        });

  return (
    <div className="grid grid-cols-3 gap-5">
      <StatTile
        icon={<Clock className="text-accent w-3.5 h-3.5" />}
        iconClassName="bg-accent/10"
        title={t("dashboard:statsGrid.blockTime")}
        value={blockTimeDisplay}
        caption={
          blockTimeSeconds === null
            ? "--"
            : t("dashboard:statsGrid.blockTimeHint", {
                count: sampledBlockCount,
              })
        }
      />
      <StatTile
        icon={<Users className="text-violet-500 w-3.5 h-3.5" />}
        iconClassName="bg-violet-50 dark:bg-gray-800"
        title={t("dashboard:statsGrid.peers")}
        value={peerDisplay}
        caption={isConnected ? t("dashboard:statsGrid.realTimeRpc") : "--"}
      />
      <StatTile
        icon={<Link className="text-amber-500 w-3.5 h-3.5" />}
        iconClassName="bg-amber-50 dark:bg-gray-800"
        title={t("dashboard:statsGrid.smartContracts")}
        value={isConnected ? smartContractsCount : "0"}
        caption={
          isConnected
            ? `${smartContractsCount} ${t("dashboard:statsGrid.deployedByYou")}`
            : "--"
        }
      />
    </div>
  );
}

export { DashboardStatsGrid };
export type { DashboardStatsGridProps };
