import { useTranslation } from "react-i18next";
import type { DerivedAccount } from "@/entities/account";
import {
  parseTransferError,
  requireSessionPassword,
  resolveWallet,
} from "@/features/wallet";
import type {
  SendConfirmErrorField,
  SendConfirmFailure,
} from "./send-confirm.types";
import { SendCheckDecision } from "./send-cross-check";
import { useSendCrossCheck } from "./send-cross-check.hook";

export type ApprovedWallet = Awaited<ReturnType<typeof resolveWallet>>;

export type SendApproval =
  { readonly isOk: true; readonly wallet: ApprovedWallet } | SendConfirmFailure;

export const sendFailure = (
  message: string,
  field: SendConfirmErrorField = "general",
): SendConfirmFailure => ({ isOk: false, field, message });

/**
 * What every transaction needs before it is signed: the account's unlocked
 * key, and its nonce and balance checked on two gateways (design 1.3).
 * @param isPasswordRequired - Settings → Security "ask on every send".
 * @returns Approves with the typed password; a failure says where to show it.
 */
export function useApproveSend(
  isPasswordRequired: boolean,
): (account: DerivedAccount, password: string) => Promise<SendApproval> {
  const { t } = useTranslation();
  const checkBeforeSend = useSendCrossCheck();

  return async (account, password) => {
    let wallet: ApprovedWallet;
    try {
      // With the setting on, the typed password decrypts the key itself, so a
      // wrong one fails here, locally, before anything is signed.
      wallet = await resolveWallet(
        account,
        isPasswordRequired ? password : requireSessionPassword(),
      );
    } catch (e) {
      const field = isPasswordRequired ? "password" : "general";
      return sendFailure(parseTransferError(e), field);
    }
    try {
      const decision = await checkBeforeSend(account.address);
      if (decision === SendCheckDecision.STOP_MISMATCH)
        return sendFailure(t("wallet:modals.send.crossCheckMismatch"));
      if (decision === SendCheckDecision.WARN_UNCHECKED)
        return sendFailure(t("wallet:modals.send.crossCheckUnchecked"));
    } catch (e) {
      return sendFailure(parseTransferError(e));
    }
    return { isOk: true, wallet };
  };
}
