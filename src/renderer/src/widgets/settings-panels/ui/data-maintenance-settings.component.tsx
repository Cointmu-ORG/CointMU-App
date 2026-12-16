import { useEffect, type JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  ChainResyncDialogs,
  useChainResync,
  useIsNodeStarting,
} from "@/features/chain-maintenance";
import { formatBytes } from "@/shared/lib";
import { useIsFullNodeMode } from "@/shared/model";
import {
  SettingButton,
  SettingRow,
  SettingsGroup,
} from "./setting-controls.component";
import { ClearCacheRow } from "./clear-cache-row.component";
import { LeftoverMiningDataRow } from "./leftover-mining-data-row.component";
import { LegacyChainDataRow } from "./legacy-chain-data-row.component";

/**
 * Settings → Advanced → Data maintenance: resync the chain from genesis,
 * delete the backup a resync (or a recovery) left behind, clear the caches
 * and remove the mining data 1.x left.
 * @returns The section.
 */
export function DataMaintenanceSettings(): JSX.Element {
  const { t } = useTranslation();
  const resync = useChainResync();
  const isNodeStarting = useIsNodeStarting();
  const { refresh } = resync;
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const backupBytes = resync.info?.backupSizeBytes ?? 0;
  // Resync and its backup are geth's; main refuses them in light mode.
  const isFull = useIsFullNodeMode();

  return (
    <SettingsGroup title={t("settings:maintenance.title")}>
      {isNodeStarting && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
          {t("common:errors.NODE_STARTING")}
        </p>
      )}
      {isFull && (
        <SettingRow
          title={t("settings:maintenance.resyncTitle")}
          description={t("settings:maintenance.resyncDesc")}
        >
          <SettingButton
            tone="danger"
            isDisabled={isNodeStarting}
            onClick={resync.open}
          >
            {t("settings:maintenance.resyncButton")}
          </SettingButton>
        </SettingRow>
      )}
      {isFull && backupBytes > 0 && (
        <SettingRow
          title={t("settings:maintenance.backupTitle")}
          description={
            <>
              {t("settings:maintenance.backupDesc", {
                size: formatBytes(backupBytes),
              })}
              {resync.hasBackupDeleteFailed && (
                <span
                  role="status"
                  className="block mt-1 text-red-600 dark:text-red-400"
                >
                  {t("settings:maintenance.backupFailed")}
                </span>
              )}
            </>
          }
        >
          <SettingButton
            isDisabled={resync.isDeletingBackup || isNodeStarting}
            onClick={() => void resync.deleteBackup()}
          >
            {t("settings:maintenance.backupDelete", {
              size: formatBytes(backupBytes),
            })}
          </SettingButton>
        </SettingRow>
      )}
      <ClearCacheRow isNodeStarting={isNodeStarting} />
      <LeftoverMiningDataRow isNodeStarting={isNodeStarting} />
      {/* Full mode's geth runs on this chain data. */}
      {!isFull && <LegacyChainDataRow isNodeStarting={isNodeStarting} />}
      <ChainResyncDialogs resync={resync} />
    </SettingsGroup>
  );
}
