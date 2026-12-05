import { useCallback, useEffect, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { DagInfo } from "@bridge/types";
import {
  deleteDag,
  getDagInfo,
  useConfirmedAction,
} from "@/features/chain-maintenance";
import { formatBytes, localizeIpcError } from "@/shared/lib";
import { DIALOG_BUTTON_CLASS, SettingsDialog } from "@/shared/ui";
import { SettingButton, SettingRow } from "./setting-controls.component";

/**
 * Settings → Advanced → Data maintenance → Remove leftover mining data (1.x):
 * the ethash DAG files 1.x mining left. Shown only while there are some;
 * nothing is deleted without the confirmation.
 * @param props.isNodeStarting - True while the node starts; main refuses then.
 * @returns The row and its confirmation, or null when no DAG files are left.
 */
export function LeftoverMiningDataRow({
  isNodeStarting,
}: {
  readonly isNodeStarting: boolean;
}): JSX.Element | null {
  const { t } = useTranslation();
  const [info, setInfo] = useState<DagInfo | null>(null);

  const refresh = useCallback((): void => {
    getDagInfo()
      .then(setInfo)
      .catch((err: unknown) => {
        console.error("[maintenance] Failed to read the DAG size", err);
      });
  }, []);
  useEffect(refresh, [refresh]);
  const action = useConfirmedAction(deleteDag, refresh);

  if (!info || info.sizeBytes === 0) return null;
  const size = formatBytes(info.sizeBytes);
  const isDisabled = action.status === "busy" || isNodeStarting;

  return (
    <>
      <SettingRow
        title={t("settings:maintenance.dagTitle")}
        description={
          <>
            {t("settings:maintenance.dagDesc", { size })}
            {action.status === "failed" && (
              <span
                role="status"
                className="block mt-1 text-red-600 dark:text-red-400"
              >
                {localizeIpcError(
                  action.error,
                  "settings:maintenance.dagFailed",
                )}
              </span>
            )}
          </>
        }
      >
        <SettingButton isDisabled={isDisabled} onClick={action.ask}>
          {t("settings:maintenance.dagButton")}
        </SettingButton>
      </SettingRow>
      {action.status === "confirm" && (
        <SettingsDialog
          title={t("settings:maintenance.dagConfirmTitle")}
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
                {t("settings:maintenance.dagConfirm")}
              </button>
            </>
          }
        >
          <p>{t("settings:maintenance.dagConfirmBody", { size })}</p>
        </SettingsDialog>
      )}
    </>
  );
}
