import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  ValidatorRunState,
  type ValidatorKeyErrorCode,
} from "@bridge/validator-keys";
import { useValidatorRunState } from "../model/use-run-state";
import { KeyError } from "./key-error.component";

const BANNER_CLASS =
  "flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm border-b shrink-0 bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-200 dark:border-red-900";
const ACTION_BUTTON =
  "px-3 py-1 rounded-md border border-current font-medium hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";

/**
 * The red header banner while the key was seen running elsewhere (L10).
 * "I stopped the other one" sends the key back to held: the liveness check
 * runs again before it loads.
 * @returns The banner; nothing unless the validator is blocked.
 */
export function BlockedValidatorAlert(): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  const state = useValidatorRunState();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<ValidatorKeyErrorCode | null>(null);
  if (state !== ValidatorRunState.BLOCKED) return null;

  const confirm = async (): Promise<void> => {
    setIsBusy(true);
    const result = await window.api.validatorKeys.confirmOtherStopped();
    setIsBusy(false);
    setError(result.ok ? null : result.code);
  };

  return (
    <div role="alert" aria-live="assertive" className={BANNER_CLASS}>
      <div className="flex-1 min-w-0">
        <p className="font-medium">{t("staking:blocked.title")}</p>
        <p className="opacity-90">{t("staking:blocked.body")}</p>
        <KeyError code={error} />
      </div>
      <button
        type="button"
        disabled={isBusy}
        onClick={() => void confirm()}
        className={ACTION_BUTTON}
      >
        {t("staking:blocked.action")}
      </button>
    </div>
  );
}
