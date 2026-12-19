import { COINTMU_NETWORK } from "@bridge/network";
import type { JSX } from "react";
import { useTranslation } from "react-i18next";

/**
 * Settings > Network: the read-only row naming the chain this session runs.
 * @returns The row.
 */
export function ActiveNetworkRow(): JSX.Element {
  const { t } = useTranslation();
  // Set by main only in a devnet session (#241).
  const devnetChainId = window.systemInfo?.devnetChainId ?? null;
  const network =
    devnetChainId === null
      ? `${COINTMU_NETWORK.name} · chain ID ${COINTMU_NETWORK.chainId}`
      : `${t("settings:networkSettings.devnetName")} · chain ID ${devnetChainId}`;
  return (
    <div className="flex items-center justify-between p-4 bg-slate-50/50 dark:bg-gray-800/30">
      <div>
        <p className="text-sm font-bold text-slate-800 dark:text-gray-100">
          {t("settings:networkSettings.networkTitle")}
        </p>
        <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
          {t("settings:networkSettings.networkDesc")}
        </p>
      </div>
      <span className="text-sm font-bold text-slate-700 dark:text-gray-300">
        {network}
      </span>
    </div>
  );
}
