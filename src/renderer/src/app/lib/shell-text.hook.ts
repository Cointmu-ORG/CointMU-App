import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { ShellText } from "@bridge/types";
import { setShellText } from "@/shared/api";

/**
 * @param t - Translation function.
 * @returns The shell text in the current language; placeholders stay for main.
 */
function buildShellText(t: TFunction): ShellText {
  const keep = { interpolation: { skipOnVariables: true } };
  return {
    trayOpen: t("common:shell.trayOpen"),
    trayQuit: t("common:shell.trayQuit"),
    traySyncing: t("common:shell.traySyncing", {
      ...keep,
      percent: "{{percent}}",
    }),
    trayWaiting: t("common:shell.trayWaiting"),
    traySynced: t("common:shell.traySynced"),
    trayOffline: t("common:shell.trayOffline"),
    trayPeers: t("common:shell.trayPeers", { ...keep, count: "{{count}}" }),
    quitConfirmTitle: t("common:shell.quitConfirmTitle"),
    quitConfirmMessage: t("common:shell.quitConfirmMessage"),
    quitConfirmDetail: t("common:shell.quitConfirmDetail"),
    quitConfirmQuit: t("common:shell.quitConfirmQuit"),
    quitConfirmCancel: t("common:shell.quitConfirmCancel"),
    quitConfirmNeverAsk: t("common:shell.quitConfirmNeverAsk"),
    quitValidatorMessage: t("common:shell.quitValidatorMessage"),
    quitValidatorDetail: t("common:shell.quitValidatorDetail"),
    trayStopWaiting: t("common:shell.trayStopWaiting"),
    fullDownloadTitle: t("common:shell.fullDownloadTitle"),
    fullDownloadMessage: t("common:shell.fullDownloadMessage"),
    fullDownloadDetail: t("common:shell.fullDownloadDetail", {
      ...keep,
      size: "{{size}}",
    }),
    fullDownloadConfirm: t("common:shell.fullDownloadConfirm"),
    fullDownloadCancel: t("common:shell.fullDownloadCancel"),
    depositTitle: t("common:shell.depositTitle"),
    depositMessage: t("common:shell.depositMessage"),
    depositDetail: t("common:shell.depositDetail"),
    depositWithdrawal: t("common:shell.depositWithdrawal"),
    depositKey: t("common:shell.depositKey"),
    depositConfirm: t("common:shell.depositConfirm"),
    depositCancel: t("common:shell.depositCancel"),
    exitTitle: t("common:shell.exitTitle"),
    exitMessage: t("common:shell.exitMessage"),
    exitDetail: t("common:shell.exitDetail"),
    exitIndex: t("common:shell.exitIndex"),
    exitFee: t("common:shell.exitFee"),
    exitConfirm: t("common:shell.exitConfirm"),
    trayValidatorNone: t("common:shell.trayValidatorNone"),
    trayValidatorWaitingForSync: t("common:shell.trayValidatorWaitingForSync"),
    trayValidatorDoppelganger: t("common:shell.trayValidatorDoppelganger"),
    trayValidatorActive: t("common:shell.trayValidatorActive"),
    trayValidatorHeld: t("common:shell.trayValidatorHeld"),
    trayValidatorBlocked: t("common:shell.trayValidatorBlocked"),
    trayValidatorMovedOut: t("common:shell.trayValidatorMovedOut"),
    trayValidatorExited: t("common:shell.trayValidatorExited"),
  };
}

/**
 * Keeps the main process's tray and quit dialog text in the UI language: sends it on start
 * and on every language change.
 */
export function useShellText(): void {
  const { t, i18n } = useTranslation();
  const language = i18n.language;

  useEffect(() => {
    setShellText(buildShellText(t)).catch((err: unknown) => {
      console.error("Failed to send the tray text", err);
    });
  }, [t, language]);
}
