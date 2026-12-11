import type { TFunction } from "i18next";
import { ethers } from "ethers";
import type { WalletAsset } from "../model/wallet-asset.types";
import { SendAmountError, validateSendAmount } from "./send-amount.util";
import { assetLabel } from "./wallet-assets.util";

export interface SendForm {
  readonly sendTo: string;
  readonly sendAmount: string;
  readonly asset: WalletAsset | null;
  readonly nativeBalance: bigint;
  /** Gas limit × gas price; null until the gas is estimated. */
  readonly feeWei: bigint | null;
  /** The same fee in CMU, as the form shows it. */
  readonly feeCmu: string | null;
}

/**
 * Why the send form cannot be sent yet.
 * @param form - What the user filled in, and the estimated fee.
 * @param t - Translates the message.
 * @returns The message to show, or null when the form may be sent.
 */
export function sendFormError(form: SendForm, t: TFunction): string | null {
  const { sendTo, sendAmount, asset, feeWei, feeCmu } = form;
  if (!sendTo) return t("wallet:modals.send.errorRecipientReq");
  if (!ethers.isAddress(sendTo))
    return t("wallet:modals.send.errorInvalidAddress");
  if (!asset) return t("wallet:modals.send.errorValidAmount");
  const check = {
    asset,
    amountText: sendAmount,
    nativeBalance: form.nativeBalance,
    feeWei: feeWei ?? 0n,
  };
  if (validateSendAmount(check) === SendAmountError.INVALID_AMOUNT)
    return t("wallet:modals.send.errorValidAmount");
  if (feeWei === null) return t("wallet:modals.send.errorGasPending");

  switch (validateSendAmount(check)) {
    case SendAmountError.INSUFFICIENT_TOKEN:
      return t("wallet:modals.send.errorInsufficientToken", {
        symbol: assetLabel(asset),
      });
    case SendAmountError.INSUFFICIENT_TOTAL:
      return t("wallet:modals.send.errorInsufficientTotal", {
        amount: sendAmount,
        fee: feeCmu,
      });
    case SendAmountError.INSUFFICIENT_GAS:
      return t("wallet:modals.send.errorInsufficientGas", { fee: feeCmu });
    default:
      return null;
  }
}
