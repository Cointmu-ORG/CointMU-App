import { useTranslation } from "react-i18next";
import type { DerivedAccount } from "@/entities/account";
import {
  parseTransferError,
  requireSessionPassword,
  resolveWallet,
} from "@/features/wallet";
import { useAppStore } from "@/shared/model";
import { assetLabel } from "../lib/wallet-assets.util";
import type {
  SendConfirmErrorField,
  SendConfirmResult,
} from "./send-confirm.types";
import { SendCheckDecision } from "./send-cross-check";
import { useSendCrossCheck } from "./send-cross-check.hook";
import { announceReceipt, submitTransfer } from "./send-transfer";
import type { WalletAsset } from "./wallet-asset.types";
import { useWalletUiStore } from "./wallet-ui.store";

export interface SendSubmitInput {
  readonly account: DerivedAccount | undefined;
  readonly from: string | null;
  readonly accounts: readonly DerivedAccount[];
  readonly asset: WalletAsset | null;
  readonly gasLimit: bigint | null;
  readonly feeCmu: string | null;
  readonly isPasswordRequired: boolean;
  /** The form's error message, or null when it may be sent. */
  readonly validate: () => string | null;
}

const failure = (
  message: string,
  field: SendConfirmErrorField = "general",
): SendConfirmResult => ({ isOk: false, field, message });

/**
 * The confirm step's send: unlock the key, check two gateways (design 1.3),
 * then sign and broadcast, and list the transaction until it is mined.
 * @param input - The filled-in form and its estimate.
 * @returns Sends with the typed password; the result says what failed.
 */
export function useSendSubmit(
  input: SendSubmitInput,
): (password: string) => Promise<SendConfirmResult> {
  const { t } = useTranslation();
  const ui = {
    sendTo: useWalletUiStore((s) => s.sendTo),
    sendAmount: useWalletUiStore((s) => s.sendAmount),
    sendGasPrice: useWalletUiStore((s) => s.sendGasPrice),
    sendLoading: useWalletUiStore((s) => s.sendLoading),
    setSendLoading: useWalletUiStore((s) => s.setSendLoading),
    setSendSuccess: useWalletUiStore((s) => s.setSendSuccess),
  };
  const addPendingTransaction = useAppStore((s) => s.addPendingTransaction);
  const removePendingTransaction = useAppStore(
    (s) => s.removePendingTransaction,
  );
  const fetchGlobalStats = useAppStore((s) => s.fetchGlobalStats);
  const checkBeforeSend = useSendCrossCheck();

  return async (password) => {
    const { account, from, asset, gasLimit, isPasswordRequired } = input;
    if (ui.sendLoading || !account || !from || !asset)
      return failure(t("wallet:errors.unexpected"));
    const validationError = input.validate();
    if (validationError) return failure(validationError);
    // validate refuses a send without a fee, so a gas limit exists.
    if (gasLimit === null) return failure(t("wallet:errors.unexpected"));

    ui.setSendLoading(true);
    let wallet: Awaited<ReturnType<typeof resolveWallet>>;
    try {
      // With the setting on, the typed password decrypts the key itself, so a
      // wrong one fails here, locally, before anything is signed.
      wallet = await resolveWallet(
        account,
        isPasswordRequired ? password : requireSessionPassword(),
      );
    } catch (e) {
      ui.setSendLoading(false);
      const field = isPasswordRequired ? "password" : "general";
      return failure(parseTransferError(e), field);
    }

    try {
      // Design 1.3: nonce and balance on two gateways before anything is signed.
      const decision = await checkBeforeSend(from);
      if (decision === SendCheckDecision.STOP_MISMATCH)
        return failure(t("wallet:modals.send.crossCheckMismatch"));
      if (decision === SendCheckDecision.WARN_UNCHECKED)
        return failure(t("wallet:modals.send.crossCheckUnchecked"));

      const sent = await submitTransfer({
        wallet,
        from,
        to: ui.sendTo,
        amount: ui.sendAmount,
        asset,
        gasLimit,
        gasPriceHex: ui.sendGasPrice,
        feeCmu: input.feeCmu,
      });
      addPendingTransaction(sent);
      ui.setSendSuccess(sent.hash);

      const addresses = input.accounts.map((a) => a.address);
      void fetchGlobalStats(from, addresses);
      announceReceipt({
        sent,
        sentLabel: `${ui.sendAmount} ${assetLabel(asset)}`,
        t,
        removePending: removePendingTransaction,
        refresh: () => fetchGlobalStats(from, addresses),
      });
      return { isOk: true };
    } catch (e) {
      return failure(parseTransferError(e));
    } finally {
      ui.setSendLoading(false);
    }
  };
}
