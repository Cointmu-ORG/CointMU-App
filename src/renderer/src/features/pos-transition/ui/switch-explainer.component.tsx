import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { DIALOG_BUTTON_CLASS, SettingsDialog } from "@/shared/ui";
import { useSwitchDateLabel } from "../lib/switch-date.hook";

const CHANGES = [
  "posTransition.explainer.miningStops",
  "posTransition.explainer.stakingReplaces",
  "posTransition.explainer.balanceSafe",
] as const;

interface SwitchExplainerProps {
  onClose: () => void;
}

/**
 * "What changes" modal for the move to Proof of Stake. Values the protocol
 * has not settled yet read "To be announced".
 * @param props - The close handler.
 * @returns The explainer dialog.
 */
export function SwitchExplainer({
  onClose,
}: SwitchExplainerProps): JSX.Element {
  const { t } = useTranslation(["mining"]);
  const switchDate = useSwitchDateLabel();
  const facts = [
    { label: t("posTransition.explainer.switchTime"), value: switchDate },
    {
      label: t("posTransition.explainer.minStake"),
      value: t("posTransition.explainer.toBeAnnounced"),
    },
    {
      label: t("posTransition.explainer.minDelegation"),
      value: t("posTransition.explainer.toBeAnnounced"),
    },
  ];
  return (
    <SettingsDialog
      title={t("posTransition.explainer.title")}
      onClose={onClose}
      actions={
        <button
          type="button"
          onClick={onClose}
          className={DIALOG_BUTTON_CLASS.primary}
        >
          {t("posTransition.explainer.close")}
        </button>
      }
    >
      <p>{t("posTransition.explainer.subtitle")}</p>
      <ul className="list-disc pl-5 space-y-1">
        {CHANGES.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ul>
      <p className="pt-2 font-semibold text-slate-800 dark:text-gray-100">
        {t("posTransition.explainer.keyDates")}
      </p>
      <dl className="space-y-1">
        {facts.map((fact) => (
          <div key={fact.label} className="flex justify-between gap-4">
            <dt>{fact.label}</dt>
            <dd className="font-medium text-slate-800 dark:text-gray-100 text-right">
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>
    </SettingsDialog>
  );
}
