import { useCallback, useEffect, useState } from "react";
import { DepositState } from "@bridge/validator-deposit";
import type { ValidatorKeyResult } from "@bridge/validator-keys";

/** About two slots: a sent deposit is rarely included sooner. */
const PENDING_POLL_MS = 12_000;

type DepositStateResult = ValidatorKeyResult<DepositState>;

/** @returns The key's deposit state (null while main answers) and a reload. */
export function useDepositState(): {
  readonly result: DepositStateResult | null;
  readonly reload: () => void;
} {
  const [result, setResult] = useState<DepositStateResult | null>(null);
  const [readCount, setReadCount] = useState(0);
  const reload = useCallback(() => setReadCount((count) => count + 1), []);

  useEffect(() => {
    let isMounted = true;
    void window.api.validatorDeposit.getState().then((answer) => {
      if (isMounted) setResult(answer);
    });
    return () => {
      isMounted = false;
    };
  }, [readCount]);

  const isPending =
    result?.ok === true && result.value === DepositState.PENDING;
  useEffect(() => {
    if (!isPending) return;
    const timer = setInterval(reload, PENDING_POLL_MS);
    return () => clearInterval(timer);
  }, [isPending, reload]);

  return { result, reload };
}
