import { useId, useState, type FormEvent, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { formatDateTime } from "@/shared/lib";
import { DIALOG_BUTTON_CLASS, Notice, SettingsDialog } from "@/shared/ui";

/** As many digits as main accepts. */
const MAX_INDEX_LENGTH = 13;

interface ExitDialogProps {
  /** The index the user must type. */
  index: string;
  earliestPayoutMs: number;
  submitLabel: string;
  isBusy: boolean;
  /** Why the last try failed; empty shows nothing. */
  error: string;
  onSubmit: (index: string) => void;
  /** Must be stable: the dialog moves the focus when it changes. */
  onClose: () => void;
}

/**
 * What an exit means, and the typed validator index that opens its button.
 * @param props - See ExitDialogProps.
 * @returns The dialog.
 */
export function ExitDialog({
  index,
  earliestPayoutMs,
  submitLabel,
  isBusy,
  error,
  onSubmit,
  onClose,
}: ExitDialogProps): JSX.Element {
  const { t, i18n } = useTranslation(["staking"]);
  const formId = useId();
  const [typed, setTyped] = useState("");
  const canSubmit = typed.trim() === index && !isBusy;

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    if (canSubmit) onSubmit(typed.trim());
  };

  return (
    <SettingsDialog
      title={t("staking:exit.title")}
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.secondary}
            onClick={onClose}
          >
            {t("staking:keys.cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={!canSubmit}
            className={`${DIALOG_BUTTON_CLASS.primary} disabled:opacity-50`}
          >
            {isBusy ? t("staking:exit.busy") : submitLabel}
          </button>
        </>
      }
    >
      <Notice tone="danger" title={t("staking:exit.warnTitle")}>
        <ul className="list-disc pl-4 space-y-1">
          <li>{t("staking:exit.warn.irreversible")}</li>
          <li>{t("staking:exit.warn.online")}</li>
          <li>
            {t("staking:exit.warn.payout", {
              time: formatDateTime(earliestPayoutMs, i18n.language),
            })}
          </li>
        </ul>
      </Notice>
      <form id={formId} onSubmit={handleSubmit}>
        <label className="block">
          <span className="block text-xs font-bold text-slate-600 dark:text-gray-300 mb-1.5">
            {t("staking:exit.typeIndex", { index })}
          </span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={MAX_INDEX_LENGTH}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-950 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </label>
      </form>
      {error && (
        <p
          role="alert"
          className="text-sm font-medium text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      )}
    </SettingsDialog>
  );
}
