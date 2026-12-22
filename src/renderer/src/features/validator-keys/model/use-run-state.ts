import { useEffect, useState } from "react";
import type { ValidatorRunState } from "@bridge/validator-keys";

/**
 * Follows the validator's run state that main polls and pushes.
 * @returns The state; null without a key or while main answers.
 */
export function useValidatorRunState(): ValidatorRunState | null {
  const [state, setState] = useState<ValidatorRunState | null>(null);
  useEffect(() => {
    const api = window.api.validatorKeys;
    let isLive = true;
    void api.getRunState().then((first) => {
      if (isLive) setState(first);
    });
    const stop = api.onRunState(setState);
    return () => {
      isLive = false;
      stop();
    };
  }, []);
  return state;
}
