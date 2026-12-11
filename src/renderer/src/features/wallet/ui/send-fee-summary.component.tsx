import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { PrivateAmount } from "@/shared/ui";
import { formatAssetAmount } from "../lib/wallet-assets.util";
import type { EstimationStatus } from "../model/gas-estimation.hook";

const CMU_DECIMALS = 18;
const TOTAL_FRACTION_DIGITS = 6;

interface SendFeeSummaryProps {
  readonly status: EstimationStatus;
  /** The fee in CMU, once estimated. */
  readonly feeCmu: string | null;
  readonly isNative: boolean;
  readonly nativeBalance: bigint;
  readonly amount: string;
}

/**
 * The network fee; for a token the CMU that pays it, for CMU the total.
 * @param props - The estimate and the amount being sent.
 * @returns The fee box.
 */
export function SendFeeSummary({
  status,
  feeCmu,
  isNative,
  nativeBalance,
  amount,
}: SendFeeSummaryProps): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="bg-slate-50 dark:bg-gray-950 border border-slate-100 dark:border-gray-800 rounded-xl p-4 space-y-3">
      <div className="flex justify-between items-center">
        <span className="text-xs font-semibold text-slate-500 dark:text-gray-400">
          {t("wallet:modals.send.networkFee")}
        </span>
        <span className="text-xs font-mono font-bold text-slate-700 dark:text-gray-200">
          {status === "estimating" && (
            <span className="text-slate-400 animate-pulse">
              {t("wallet:modals.send.estimating")}
            </span>
          )}
          {status === "ready" && feeCmu && <span>{feeCmu} CMU</span>}
          {status === "error" && (
            <span className="text-amber-500">
              {t("wallet:modals.send.couldNotEstimate")}
            </span>
          )}
          {status === "idle" && <span className="text-slate-400">—</span>}
        </span>
      </div>

      {!isNative && (
        <>
          <div className="h-px bg-slate-200 dark:bg-gray-800" />
          <div className="flex justify-between items-center">
            <span className="text-xs font-semibold text-slate-500 dark:text-gray-400">
              {t("wallet:modals.send.cmuGasBalance")}
            </span>
            <span className="text-xs font-mono font-bold text-slate-700 dark:text-gray-200">
              <PrivateAmount>
                {formatAssetAmount(nativeBalance, CMU_DECIMALS)}
              </PrivateAmount>{" "}
              CMU
            </span>
          </div>
        </>
      )}

      {isNative && amount && feeCmu && status === "ready" && (
        <>
          <div className="h-px bg-slate-200 dark:bg-gray-800" />
          <div className="flex justify-between items-center">
            <span className="text-sm font-bold text-slate-800 dark:text-gray-100">
              {t("wallet:modals.send.totalDeducted")}
            </span>
            <span className="text-sm font-mono font-bold text-slate-800 dark:text-gray-100">
              {(parseFloat(amount) + parseFloat(feeCmu)).toFixed(
                TOTAL_FRACTION_DIGITS,
              )}{" "}
              CMU
            </span>
          </div>
        </>
      )}
    </div>
  );
}
