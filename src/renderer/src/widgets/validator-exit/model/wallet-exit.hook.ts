import { formatEther } from "ethers";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PreparedWalletExit } from "@bridge/validator-exit";
import type { DerivedAccount } from "@/entities/account";
import {
  announceReceipt,
  type ContractCall,
  type ContractCallQuote,
  NATIVE_ASSET_ADDRESS,
  parseTransferError,
  quoteContractCall,
  type SendConfirmResult,
  type SendSummary,
  sendFailure,
  signContractCall,
  useApproveSend,
} from "@/features/wallet";
import { useAppStore } from "@/shared/model";

/** `0x` and the 48 bytes of a public key: the first part of the call data. */
const PUBKEY_LENGTH = 98;

interface Review {
  readonly call: ContractCall;
  readonly quote: ContractCallQuote;
  readonly summary: SendSummary;
}

/** Lists the sent request and notifies once it is mined, like any send. */
function useTrackExit(
  account: DerivedAccount,
): (hash: string, summary: SendSummary) => void {
  const { t } = useTranslation();
  const addPending = useAppStore((s) => s.addPendingTransaction);
  const removePending = useAppStore((s) => s.removePendingTransaction);
  const fetchGlobalStats = useAppStore((s) => s.fetchGlobalStats);
  return (hash, { toAddress, amount, feeCmu }) => {
    const sent = {
      hash,
      from: account.address,
      to: toAddress,
      amount: Number(amount),
      timestamp: Date.now(),
      gas: parseFloat(feeCmu),
    };
    addPending(sent);
    const refresh = (): Promise<void> =>
      fetchGlobalStats(account.address, [account.address]);
    void refresh();
    announceReceipt({
      sent,
      sentLabel: t("staking:exit.request"),
      t,
      removePending,
      refresh,
    });
  };
}

export interface WalletExitFlow {
  /** Set once the request is prepared and waits for the confirmation. */
  readonly summary: SendSummary | null;
  readonly isPreparing: boolean;
  readonly error: string;
  readonly prepare: (index: string) => Promise<void>;
  readonly confirm: (password: string) => Promise<SendConfirmResult>;
  readonly back: () => void;
}

/**
 * The EIP-7002 exit: prepare in main, review, sign in the wallet, submit to
 * main.
 * @param account - The active account: the validator's withdrawal address.
 * @param isPasswordRequired - Settings → Security "ask on every send".
 * @param onSent - Called once main has sent the request.
 * @returns The flow's state and steps.
 */
export function useWalletExit(
  account: DerivedAccount,
  isPasswordRequired: boolean,
  onSent: () => void,
): WalletExitFlow {
  const { t } = useTranslation();
  const [review, setReview] = useState<Review | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const [error, setError] = useState("");
  const approve = useApproveSend(isPasswordRequired);
  const track = useTrackExit(account);

  const back = useCallback(() => {
    setReview(null);
    void window.api.validatorExit.cancelWallet();
  }, []);
  useEffect(
    () => () => void window.api.validatorExit.cancelWallet(),
    // Only when the dialog goes away.
    [],
  );

  /** @throws When the cost cannot be read, or the call would revert. */
  const quoteReview = async (exit: PreparedWalletExit): Promise<void> => {
    if (exit.withdrawalAddress.toLowerCase() !== account.address.toLowerCase())
      return setError(t("staking:validatorDeposit.accountChanged"));
    const { to, value, data } = exit.transaction;
    const call = { to, value: BigInt(value), data };
    const quote = await quoteContractCall(account.address, call);
    const amount = formatEther(value);
    if (!quote.isAffordable)
      return setError(t("staking:validatorDeposit.insufficient", { amount }));
    const summary: SendSummary = {
      fromLabel: account.label,
      fromAddress: account.address,
      toAddress: to,
      toName: t("staking:exit.contract"),
      amount,
      symbol: "CMU",
      tokenAddress: NATIVE_ASSET_ADDRESS,
      feeCmu: quote.feeCmu,
      isNative: true,
      details: [
        { label: t("staking:exit.fieldIndex"), value: exit.index },
        {
          label: t("staking:validatorDeposit.fieldKey"),
          // From the call the wallet signs, not from what was asked for.
          value: data.slice(0, PUBKEY_LENGTH),
        },
      ],
    };
    setReview({ call, quote, summary });
  };

  const prepare = async (index: string): Promise<void> => {
    setError("");
    setIsPreparing(true);
    try {
      const prepared = await window.api.validatorExit.prepareWallet(index);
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
      const { wallet } = approval;
      const raw = await signContractCall(wallet, review.call, review.quote);
      const sent = await window.api.validatorExit.submitWallet(raw);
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
