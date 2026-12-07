import {
  useId,
  useRef,
  useState,
  type FormEvent,
  type JSX,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { MockBadge } from "@/entities/staking-pool";
import { DIALOG_BUTTON_CLASS, Notice, SettingsDialog } from "@/shared/ui";
import { useWriteBlockReason } from "@/shared/model";
import type { WriteOutcome } from "../model/simulated-write";

export interface SummaryRow {
  readonly label: string;
  readonly value: ReactNode;
}

interface ConfirmWriteDialogProps {
  title: string;
  rows: readonly SummaryRow[];
  /** Shown under the summary, such as "This can't be cancelled". */
  warning?: ReactNode;
  confirmLabel: string;
  onBack: () => void;
  onConfirm: (password: string) => Promise<WriteOutcome>;
}

/**
 * The password step every staking write goes through, as a send does. While
 * the pool service is the mock, the write only changes simulated state and
 * the dialog says so.
 * @param props - Title, summary, warning, confirm label and handlers.
 * @returns The confirm dialog.
 */
export function ConfirmWriteDialog({
  title,
  rows,
  warning,
  confirmLabel,
  onBack,
  onConfirm,
}: ConfirmWriteDialogProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const inputId = useId();
  const errorId = useId();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<{ field: string; text: string } | null>(
    null,
  );
  const [isBusy, setIsBusy] = useState(false);
  const writeBlock = useWriteBlockReason();
  const isBusyRef = useRef(false);

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (isBusyRef.current || writeBlock !== null) return;
    if (!password) {
      setError({
        field: "password",
        text: t("staking:confirm.passwordRequired"),
      });
      return;
    }
    isBusyRef.current = true;
    setIsBusy(true);
    const outcome = await onConfirm(password);
    setPassword("");
    isBusyRef.current = false;
    setIsBusy(false);
    if (outcome.isOk) return;
    setError({
      field: outcome.field,
      text: outcome.detail ?? t(`staking:errors.${outcome.code}`),
    });
  };

  const hasPasswordError = error?.field === "password";
  return (
    <SettingsDialog
      title={title}
      onClose={isBusy ? undefined : onBack}
      actions={
        <>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.secondary}
            onClick={onBack}
            disabled={isBusy}
          >
            {t("staking:confirm.back")}
          </button>
          <button
            type="submit"
            form={inputId + "-form"}
            className={DIALOG_BUTTON_CLASS.primary}
            disabled={isBusy || writeBlock !== null}
          >
            {writeBlock ?? confirmLabel}
          </button>
        </>
      }
    >
      <form
        id={inputId + "-form"}
        onSubmit={(event) => void handleSubmit(event)}
        aria-busy={isBusy}
        className="space-y-4"
      >
        <dl className="rounded-xl border border-slate-200 dark:border-gray-800 divide-y divide-slate-100 dark:divide-gray-800">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex justify-between gap-4 px-4 py-2.5"
            >
              <dt className="text-slate-500 dark:text-gray-400">{row.label}</dt>
              <dd className="font-semibold text-slate-800 dark:text-gray-100 text-right">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
        {warning}
        <Notice
          tone="info"
          title={
            <span className="inline-flex items-center gap-2">
              <MockBadge />
              {t("staking:mock.simulationTitle")}
            </span>
          }
        >
          {t("staking:mock.simulationBody")}
        </Notice>
        <div>
          <label
            htmlFor={inputId}
            className="block text-xs font-bold text-slate-600 dark:text-gray-300 mb-1.5"
          >
            {t("staking:confirm.passwordLabel")}
          </label>
          <input
            id={inputId}
            type="password"
            autoComplete="current-password"
            value={password}
            disabled={isBusy}
            aria-invalid={hasPasswordError}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
            }}
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-950 text-sm text-slate-800 dark:text-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>
        {error && (
          <p
            id={errorId}
            role="alert"
            className="text-xs font-medium text-red-600 dark:text-red-400"
          >
            {error.text}
          </p>
        )}
      </form>
    </SettingsDialog>
  );
}
