import { type JSX, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Clock, Layers, Link, Server, Users } from "lucide-react";
import type { DashboardStakingState } from "@/entities/validator";
import { formatGweiAsCmu } from "@/shared/lib";

const BLOCK_TIME_FRACTION_DIGITS = 1;
const NO_VALUE = "--";

interface DashboardStatsGridProps {
  isConnected: boolean;
  /** Measured over the recent blocks; null when there are too few. */
  blockTimeSeconds: number | null;
  sampledBlockCount: number;
  peerDisplay: string;
  smartContractsCount: number;
  /** null where Staking is unavailable: block time and peers stay (#185 B6). */
  staking: DashboardStakingState | null;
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
 * Your validators (tracked count, summed balance at head) and the network's
 * active validators (#185 B6, D1). A failed read shows "--" with a caption;
 * a gateway that refuses the validator list shows a bare "--" (D2).
 * @param props - The staking read state.
 * @returns The two tiles.
 */
function StakingTiles({
  staking,
}: {
  staking: DashboardStakingState;
}): JSX.Element {
  const { t, i18n } = useTranslation();
  const isReady = staking.status === "ready";
  const failedCaption =
    staking.status === "error"
      ? t("dashboard:statsGrid.beaconUnavailable")
      : NO_VALUE;
  const activeValidators = isReady ? staking.activeValidators : null;
  return (
    <>
      <StatTile
        icon={<Server className="text-accent w-3.5 h-3.5" />}
        iconClassName="bg-accent/10"
        title={t("dashboard:statsGrid.yourValidators")}
        value={
          isReady
            ? `${formatGweiAsCmu(staking.trackedBalanceGwei)} CMU`
            : NO_VALUE
        }
        caption={
          isReady
            ? t("dashboard:statsGrid.trackedValidators", {
                count: staking.trackedCount,
              })
            : failedCaption
        }
      />
      <StatTile
        icon={<Layers className="text-violet-500 w-3.5 h-3.5" />}
        iconClassName="bg-violet-50 dark:bg-gray-800"
        title={t("dashboard:statsGrid.activeValidators")}
        value={activeValidators?.toLocaleString(i18n.language) ?? NO_VALUE}
        caption={
          activeValidators === null
            ? failedCaption
            : t("dashboard:statsGrid.atHead")
        }
      />
    </>
  );
}

/**
 * Three-column KPI grid: the block time measured over the recent blocks and
 * the connected peers (or, where Staking is available, the staking tiles),
 * and the smart contracts the active wallet deployed.
 * @param props - Connection state and the KPI values.
 * @returns The rendered dashboard stats grid.
 */
function DashboardStatsGrid({
  isConnected,
  blockTimeSeconds,
  sampledBlockCount,
  peerDisplay,
  smartContractsCount,
  staking,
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
      {staking === null ? (
        <>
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
        </>
      ) : (
        <StakingTiles staking={staking} />
      )}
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
