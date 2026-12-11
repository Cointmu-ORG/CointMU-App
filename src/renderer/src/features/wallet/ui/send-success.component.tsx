import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";

/**
 * The send's result: the transaction hash and Done.
 * @param props.txHash - The broadcast transaction's hash.
 * @param props.onDone - Closes the send modal.
 * @returns The result view.
 */
export function SendSuccess({
  txHash,
  onDone,
}: {
  readonly txHash: string;
  readonly onDone: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="p-8">
      <div className="text-center py-6">
        <div className="w-16 h-16 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4">
          <Check width={32} height={32} strokeWidth={3} />
        </div>
        <p className="text-lg font-bold text-slate-800 dark:text-gray-100 mb-2">
          {t("wallet:modals.send.successTitle")}
        </p>
        <p className="text-xs text-slate-500 dark:text-gray-400 mb-1">
          {t("wallet:modals.send.txHash")}
        </p>
        <p className="text-xs font-mono text-slate-700 dark:text-gray-200 break-all bg-slate-50 dark:bg-gray-950 border border-slate-200 dark:border-gray-700 rounded-xl px-3 py-2 mb-6">
          {txHash}
        </p>
        <button
          onClick={onDone}
          className="w-full py-3.5 bg-slate-100 dark:bg-gray-800 text-slate-700 dark:text-gray-200 font-bold rounded-xl hover:bg-slate-200 dark:hover:bg-gray-700 transition-colors"
        >
          {t("wallet:modals.send.doneBtn")}
        </button>
      </div>
    </div>
  );
}
