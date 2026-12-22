import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { isValidatorRunning } from "@bridge/validator-keys";
import { useValidatorRunState } from "../model/use-run-state";

/**
 * What an update's restart costs the validator (design 3.7), for the update
 * prompts.
 * @returns The line; nothing unless the validator runs.
 */
export function ValidatorUpdateNote(): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  if (!isValidatorRunning(useValidatorRunState())) return null;
  return (
    <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
      {t("staking:online.updateNote")}
    </p>
  );
}
