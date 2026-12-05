import { useId, type JSX, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

interface AmountFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onMax: () => void;
  /** Under the field: what is available. */
  hint: ReactNode;
  error: string | null;
}

/**
 * A CMU amount input with a Max button. Plain decimals only (see parseCmu).
 * @param props - Label, value, handlers, hint and error.
 * @returns The labelled field.
 */
export function AmountField({
  label,
  value,
  onChange,
  onMax,
  hint,
  error,
}: AmountFieldProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const inputId = useId();
  const noteId = useId();
  return (
    <div>
      <label
        htmlFor={inputId}
        className="block text-xs font-bold text-slate-600 dark:text-gray-300 mb-1.5"
      >
        {label}
      </label>
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-950 px-3 focus-within:ring-2 focus-within:ring-accent">
        <input
          id={inputId}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={value}
          aria-invalid={error !== null}
          aria-describedby={noteId}
          onChange={(event) => onChange(event.target.value)}
          className="flex-1 min-w-0 py-2.5 bg-transparent text-lg font-semibold text-slate-800 dark:text-gray-100 focus:outline-none"
        />
        <span className="text-xs font-semibold text-slate-400">CMU</span>
        <button
          type="button"
          onClick={onMax}
          className="text-xs font-bold text-accent px-2 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {t("staking:amount.max")}
        </button>
      </div>
      <p
        id={noteId}
        role={error ? "alert" : undefined}
        className={`mt-1.5 text-xs ${error ? "font-medium text-red-600 dark:text-red-400" : "text-slate-500 dark:text-gray-400"}`}
      >
        {error ?? hint}
      </p>
    </div>
  );
}
