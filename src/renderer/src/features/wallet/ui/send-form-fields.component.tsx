import type { JSX } from "react";
import { useTranslation } from "react-i18next";

const INPUT_CLASS =
  "w-full bg-slate-50 dark:bg-gray-950 border border-slate-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-accent focus:bg-white dark:focus:bg-gray-900 dark:text-white transition-all font-mono text-sm disabled:opacity-50 disabled:cursor-not-allowed";

interface SendFormFieldsProps {
  readonly sendTo: string;
  /** The wallet's or the address book's name for the recipient. */
  readonly recipientName: string | undefined;
  readonly sendAmount: string;
  readonly symbol: string;
  readonly isDisabled: boolean;
  readonly isMaxDisabled: boolean;
  readonly onRecipientChange: (value: string) => void;
  readonly onAmountChange: (value: string) => void;
  readonly onMax: () => void;
}

/**
 * The recipient and amount fields, with Max.
 * @param props - The values and their handlers.
 * @returns Both fields.
 */
export function SendFormFields(props: SendFormFieldsProps): JSX.Element {
  const { t } = useTranslation();
  const { recipientName, isDisabled } = props;
  return (
    <>
      <div>
        <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-2">
          {t("wallet:modals.send.recipientLabel")}
        </label>
        <input
          type="text"
          value={props.sendTo}
          onChange={(e) => props.onRecipientChange(e.target.value)}
          disabled={isDisabled}
          placeholder="0x..."
          className={`px-4 py-3 ${INPUT_CLASS}`}
        />
        {recipientName !== undefined && (
          <p className="mt-1.5 text-xs font-semibold text-slate-500 dark:text-gray-400 truncate">
            {t("wallet:modals.send.recipientName", { name: recipientName })}
          </p>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-bold text-slate-700 dark:text-gray-200">
            {t("wallet:modals.send.amountLabel")}
          </label>
          <button
            type="button"
            onClick={props.onMax}
            disabled={props.isMaxDisabled}
            className="text-xs font-bold text-accent hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {t("wallet:modals.send.maxBtn")}
          </button>
        </div>
        <div className="relative">
          <input
            type="text"
            inputMode="decimal"
            value={props.sendAmount}
            onChange={(e) => props.onAmountChange(e.target.value)}
            disabled={isDisabled}
            placeholder="0.00"
            className={`pl-4 pr-20 py-3 ${INPUT_CLASS}`}
          />
          <span className="absolute right-4 top-3.5 text-sm font-bold text-slate-400">
            {props.symbol}
          </span>
        </div>
      </div>
    </>
  );
}
