import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DEPOSIT_CMU,
  type PreparedDeposit,
  type WithdrawalKind,
} from "@bridge/validator-deposit";
import type { DerivedAccount } from "@/entities/account";
import {
  announceReceipt,
  type ContractCall,
  type ContractCallQuote,
  parseTransferError,
  quoteContractCall,
  type SendConfirmResult,
  type SendSummary,
  sendFailure,
  signContractCall,
  useApproveSend,
} from "@/features/wallet";
import { useAppStore } from "@/shared/model";
import { depositSummary } from "./deposit-summary";

interface Review {
  readonly call: ContractCall;
  readonly quote: ContractCallQuote;
  readonly summary: SendSummary;
}

/**
 * The contract writes more storage for some deposit counts than for others,
 * and an estimate does not see the deposits that are mined first. The highest
 * use seen is 84,702 gas.
 */
const DEPOSIT_GAS_LIMIT = 200_000n;

const callOf = ({ transaction }: PreparedDeposit): ContractCall => ({
  to: transaction.to,
  value: BigInt(transaction.value),
  data: transaction.data,
  gasLimit: DEPOSIT_GAS_LIMIT,
});

/** Lists the sent deposit and notifies once it is mined, like any send. */
function useTrackDeposit(
  account: DerivedAccount,
): (hash: string, summary: SendSummary) => void {
  const { t } = useTranslation();
  const addPending = useAppStore((s) => s.addPendingTransaction);
  const removePending = useAppStore((s) => s.removePendingTransaction);
  const fetchGlobalStats = useAppStore((s) => s.fetchGlobalStats);
  return (hash, { toAddress, feeCmu }) => {
    const sent = {
      hash,
      from: account.address,
      to: toAddress,
      amount: DEPOSIT_CMU,
      timestamp: Date.now(),
      gas: parseFloat(feeCmu),
    };
    addPending(sent);
    const refresh = (): Promise<void> =>
      fetchGlobalStats(account.address, [account.address]);
    void refresh();
    announceReceipt({
      sent,
      sentLabel: `${DEPOSIT_CMU} CMU`,
      t,
      removePending,
      refresh,
    });
  };
}

export interface DepositFlow {
  /** Set once the deposit is prepared and waits for the confirmation. */
  readonly summary: SendSummary | null;
  readonly isPreparing: boolean;
  readonly error: string;
  readonly prepare: (kind: WithdrawalKind) => Promise<void>;
  readonly confirm: (password: string) => Promise<SendConfirmResult>;
  readonly back: () => void;
}

/**
 * Prepare in main, review, sign in the wallet, submit to main.
 * @param account - The active account: it pays and gets the withdrawals.
 * @param isPasswordRequired - Settings → Security "ask on every send".
 * @param onSent - Called once main has sent the deposit.
 * @returns The flow's state and steps.
 */
export function useDepositFlow(
  account: DerivedAccount,
  isPasswordRequired: boolean,
  onSent: () => void,
): DepositFlow {
  const { t } = useTranslation();
  const [review, setReview] = useState<Review | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const [error, setError] = useState("");
  const approve = useApproveSend(isPasswordRequired);
  const track = useTrackDeposit(account);

  const back = useCallback(() => {
    setReview(null);
    void window.api.validatorDeposit.cancel();
  }, []);
  useEffect(
    () => () => void window.api.validatorDeposit.cancel(),
    // Only when the dialog goes away.
    [],
  );

  /** @throws When the cost cannot be read, or the call would revert. */
  const quoteReview = async (deposit: PreparedDeposit): Promise<void> => {
    const isSameAccount =
      deposit.withdrawalAddress.toLowerCase() === account.address.toLowerCase();
    if (!isSameAccount)
      return setError(t("staking:validatorDeposit.accountChanged"));
    const call = callOf(deposit);
    const quote = await quoteContractCall(account.address, call);
    if (!quote.isAffordable)
      return setError(
        t("staking:validatorDeposit.insufficient", { amount: DEPOSIT_CMU }),
      );
    const summary = depositSummary(deposit, account, quote.feeCmu, t);
    setReview({ call, quote, summary });
  };

  const prepare = async (kind: WithdrawalKind): Promise<void> => {
    setError("");
    setIsPreparing(true);
    try {
      const prepared = await window.api.validatorDeposit.prepare(kind);
      if (prepared.ok) await quoteReview(prepared.value);
      else setError(t(`staking:keys.error.${prepared.code}`));
    } catch (e) {
      setError(parseTransferError(e));
    } finally {
      setIsPreparing(false);
    }
  };

  const confirm = async (password: string): Promise<SendConfirmResult> => {
    if (review === null) return sendFailure(t("wallet:errors.unexpected"));
    const approval = await approve(account, password);
    if (!approval.isOk) return approval;
    try {
      const raw = await signContractCall(
        approval.wallet,
        review.call,
        review.quote,
      );
      const sent = await window.api.validatorDeposit.submit(raw);
      if (!sent.ok) return sendFailure(t(`staking:keys.error.${sent.code}`));
      track(sent.value, review.summary);
      onSent();
      return { isOk: true };
    } catch (e) {
      return sendFailure(parseTransferError(e));
    }
  };

  return {
    summary: review?.summary ?? null,
    isPreparing,
    error,
    prepare,
    confirm,
    back,
  };
}
