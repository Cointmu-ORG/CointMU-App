import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  DIALOG_BUTTON_CLASS,
  Notice,
  SettingsDialog,
  TbaChip,
} from "@/shared/ui";

interface SwitchToDelegationDialogProps {
  onClose: () => void;
  onBrowsePools: () => void;
}

/**
 * Validator / Switch to delegation: the three steps, with exit and return
 * times not decided yet. Exiting needs the validator key, which this app
 * does not hold, so the dialog explains and leads to the pool list.
 * @param props - Close and browse handlers.
 * @returns The dialog.
 */
export function SwitchToDelegationDialog({
  onClose,
  onBrowsePools,
}: SwitchToDelegationDialogProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const steps = [
    { key: "exit", label: t("staking:switch.step1"), isTba: true },
    { key: "return", label: t("staking:switch.step2"), isTba: true },
    { key: "pool", label: t("staking:switch.step3"), isTba: false },
  ];
  return (
    <SettingsDialog
      title={t("staking:switch.title")}
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.secondary}
            onClick={onClose}
          >
            {t("staking:confirm.cancel")}
          </button>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.primary}
            onClick={onBrowsePools}
          >
            {t("staking:switch.browse")}
          </button>
        </>
      }
    >
      <ol className="space-y-2">
        {steps.map((step, i) => (
          <li key={step.key} className="flex items-center gap-3">
            <span className="w-5 h-5 shrink-0 rounded-full bg-slate-100 dark:bg-gray-800 text-[11px] font-bold flex items-center justify-center">
              {i + 1}
            </span>
            <span className="flex-1">{step.label}</span>
            {step.isTba && <TbaChip />}
          </li>
        ))}
      </ol>
      <Notice tone="warning" title={t("staking:switch.noUndoTitle")}>
        {t("staking:switch.noUndoBody")}
      </Notice>
      <p className="text-xs">{t("staking:switch.keysNote")}</p>
    </SettingsDialog>
  );
}
