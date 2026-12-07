import { useCallback, useEffect, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { LegacyChainDataInfo } from "@bridge/types";
import {
  deleteLegacyChainData,
  getLegacyChainDataInfo,
  useConfirmedAction,
} from "@/features/chain-maintenance";
import { formatBytes, localizeIpcError } from "@/shared/lib";
import { DIALOG_BUTTON_CLASS, SettingsDialog } from "@/shared/ui";
import { SettingButton, SettingRow } from "./setting-controls.component";

/**
 * Settings → Advanced → Data maintenance → Delete the 1.x chain data (N18):
 * the blockchain a 1.x geth downloaded, which light mode never reads. Shown
 * only while there is some; nothing is deleted without the confirmation.
 * @param props.isNodeStarting - True while the node starts; main refuses then.
 * @returns The row and its confirmation, or null when there is none.
 */
export function LegacyChainDataRow({
  isNodeStarting,
}: {
  readonly isNodeStarting: boolean;
}): JSX.Element | null {
  const { t } = useTranslation();
  const [info, setInfo] = useState<LegacyChainDataInfo | null>(null);

  const refresh = useCallback((): void => {
    getLegacyChainDataInfo()
      .then(setInfo)
      .catch((err: unknown) => {
        console.error("[maintenance] Failed to read the 1.x chain size", err);
      });
  }, []);
  useEffect(refresh, [refresh]);
  const action = useConfirmedAction(deleteLegacyChainData, refresh);

  if (!info || info.sizeBytes === 0) return null;
  const size = formatBytes(info.sizeBytes);
  const isDisabled = action.status === "busy" || isNodeStarting;

  return (
    <>
      <SettingRow
        title={t("settings:maintenance.legacyChainTitle")}
        description={
          <>
            {t("settings:maintenance.legacyChainDesc", { size })}
            {action.status === "failed" && (
              <span
                role="status"
                className="block mt-1 text-red-600 dark:text-red-400"
              >
                {localizeIpcError(
                  action.error,
                  "settings:maintenance.legacyChainFailed",
                )}
              </span>
            )}
          </>
        }
      >
        <SettingButton isDisabled={isDisabled} onClick={action.ask}>
          {t("settings:maintenance.legacyChainButton")}
        </SettingButton>
      </SettingRow>
      {action.status === "confirm" && (
        <SettingsDialog
          title={t("settings:maintenance.legacyChainConfirmTitle")}
          onClose={action.cancel}
          actions={
            <>
              <button
                className={DIALOG_BUTTON_CLASS.secondary}
                onClick={action.cancel}
              >
                {t("settings:general.cancel")}
              </button>
              <button
                className={DIALOG_BUTTON_CLASS.danger}
                onClick={() => void action.run()}
              >
                {t("settings:maintenance.legacyChainConfirm")}
              </button>
            </>
          }
        >
          <p>{t("settings:maintenance.legacyChainConfirmBody", { size })}</p>
        </SettingsDialog>
      )}
    </>
  );
}
