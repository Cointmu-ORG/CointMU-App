import { type JSX } from "react";
import { useTranslation } from "react-i18next";
import { TARGET_BLOCK_TIME_SECONDS } from "../config/dashboard.constants";

interface NetworkHealthPanelProps {
  isConnected: boolean;
  blockDisplay: string;
  peerDisplay: string;
  difficultyDisplay: string;
  gasDisplay: string;
}

/**
 * Network health panel summarizing chain height, peers, difficulty and
 * suggested gas.
 * @param props - Connection state and the formatted network metric strings.
 * @returns The rendered network health panel.
 */
function NetworkHealthPanel({
  isConnected,
  blockDisplay,
  peerDisplay,
  difficultyDisplay,
  gasDisplay,
}: NetworkHealthPanelProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 p-6 flex flex-col h-full">
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${isConnected ? "bg-emerald-500" : "bg-red-400"}`}
          />
          <p className="text-sm font-medium text-slate-700 dark:text-gray-100">
            {isConnected
              ? t("dashboard:networkHealth.healthy")
              : t("dashboard:networkHealth.disconnected")}
          </p>
        </div>
        <span className="text-[10px] font-semibold tracking-wide text-slate-500 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-gray-800 border border-slate-200 dark:border-gray-700">
          {t("dashboard:networkHealth.consensus", {
            seconds: TARGET_BLOCK_TIME_SECONDS,
          })}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-4">
        <div>
          <p className="text-[10px] font-semibold tracking-wider uppercase text-slate-400 mb-1">
            {t("dashboard:networkHealth.chainHeight")}
          </p>
          <p className="text-xl font-bold text-slate-800 dark:text-gray-100 font-mono">
            {blockDisplay}
          </p>
          <p className="text-[10px] text-slate-400">
            {t("dashboard:networkHealth.latestBlock")}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold tracking-wider uppercase text-slate-400 mb-1">
            {t("dashboard:networkHealth.peers")}
          </p>
          <p className="text-xl font-bold text-slate-800 dark:text-gray-100 font-mono">
            {peerDisplay}
          </p>
          <p className="text-[10px] text-slate-400">
            {t("dashboard:networkHealth.gossipConnected")}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold tracking-wider uppercase text-slate-400 mb-1">
            {t("dashboard:networkHealth.difficulty")}
          </p>
          <p className="text-xl font-bold text-slate-800 dark:text-gray-100 font-mono">
            {difficultyDisplay}
          </p>
          <p className="text-[10px] text-slate-400">
            {t("dashboard:networkHealth.currentNetwork")}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold tracking-wider uppercase text-slate-400 mb-1">
            {t("dashboard:networkHealth.gasAvg")}
          </p>
          <p className="text-xl font-bold text-slate-800 dark:text-gray-100 font-mono">
            {gasDisplay}{" "}
            <span className="text-sm font-medium text-slate-400">gwei</span>
          </p>
          <p className="text-[10px] text-slate-400">
            {t("dashboard:networkHealth.suggestedPrice")}
          </p>
        </div>
      </div>
    </div>
  );
}

export { NetworkHealthPanel };
export type { NetworkHealthPanelProps };
