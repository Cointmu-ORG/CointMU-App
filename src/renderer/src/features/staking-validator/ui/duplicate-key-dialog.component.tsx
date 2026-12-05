import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { Liveness } from "@/entities/validator";
import { DIALOG_BUTTON_CLASS, Notice, SettingsDialog } from "@/shared/ui";

interface DuplicateKeyDialogProps {
  liveness: Liveness;
  epoch: number;
  onClose: () => void;
  onCheckAgain: () => void;
}

/**
 * Validator / Duplicate key warning. A key that attested last epoch is
 * running somewhere; starting it a second time gets both slashed. The app
 * never starts a validator: this only explains what was found.
 * @param props - Liveness in the last epoch, that epoch and handlers.
 * @returns The dialog.
 */
export function DuplicateKeyDialog({
  liveness,
  epoch,
  onClose,
  onCheckAgain,
}: DuplicateKeyDialogProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const isLive = liveness === Liveness.ONLINE;
  return (
    <SettingsDialog
      title={
        isLive
          ? t("staking:duplicate.liveTitle")
          : t("staking:duplicate.quietTitle")
      }
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.secondary}
            onClick={onCheckAgain}
          >
            {t("staking:duplicate.checkAgain")}
          </button>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.primary}
            onClick={onClose}
          >
            {isLive
              ? t("staking:duplicate.dontStart")
              : t("staking:duplicate.close")}
          </button>
        </>
      }
    >
      {isLive ? (
        <>
          <p>{t("staking:duplicate.liveBody", { epoch })}</p>
          <ol className="list-decimal pl-5 space-y-1">
            <li>{t("staking:duplicate.step1")}</li>
            <li>{t("staking:duplicate.step2")}</li>
            <li>{t("staking:duplicate.step3")}</li>
          </ol>
          <Notice tone="danger" title={t("staking:duplicate.slashTitle")}>
            {t("staking:duplicate.slashBody")}
          </Notice>
        </>
      ) : (
        <p>{t("staking:duplicate.quietBody", { epoch })}</p>
      )}
    </SettingsDialog>
  );
}
