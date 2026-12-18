import { useCallback, useEffect, useState } from "react";
import type {
  ValidatorKeyResult,
  ValidatorKeySummary,
} from "@bridge/validator-keys";

/**
 * Reads this install's validator key from main.
 * @returns The answer (null while it loads) and a way to read it again.
 */
export function useValidatorKey(): {
  result: ValidatorKeyResult<ValidatorKeySummary> | null;
  reload: () => void;
} {
  const [result, setResult] =
    useState<ValidatorKeyResult<ValidatorKeySummary> | null>(null);
  const reload = useCallback(() => {
    void window.api.validatorKeys.getSummary().then(setResult);
  }, []);
  useEffect(reload, [reload]);
  return { result, reload };
}
