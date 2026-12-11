import type { DerivedAccount } from "@/entities/account";
import { useAddressNameOf } from "@/entities/address-name";
import { type JSX, useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ethers } from "ethers";
import { AlertCircle } from "lucide-react";
import { getSetting } from "@/shared/api";
import { useWalletAssets } from "../lib/wallet-assets.hook";
import { assetLabel, sendableAssets } from "../lib/wallet-assets.util";
import { amountInputPattern, maxSendAmount } from "../lib/send-amount.util";
import { sendFormError } from "../lib/send-form-error";
import {
  NATIVE_ASSET_ADDRESS,
  type WalletAsset,
} from "../model/wallet-asset.types";
import { useWalletUiStore } from "../model/wallet-ui.store";
import {
  NATIVE_TRANSFER_GAS,
  applyGasBuffer,
  formatGasFee,
  useGasEstimation,
} from "../model/gas-estimation.hook";
import { useSendSubmit } from "../model/send-submit.hook";
import type { SendSummary } from "../model/send-confirm.types";
import { SendConfirmModal } from "./send-confirm-modal.component";
import { SendAssetPicker } from "./send-asset-picker.component";
import { SendFeeSummary } from "./send-fee-summary.component";
import { SendFormFields } from "./send-form-fields.component";
import { SendSuccess } from "./send-success.component";

interface SendModalProps {
  activeAccount: DerivedAccount | undefined;
  activeWalletAddress: string | null;
  accounts: DerivedAccount[];
  onDone: () => void;
}

/**
 * @returns The wallet's own label for the recipient, else its saved name.
 */
function nameRecipient(
  recipient: string,
  accounts: readonly DerivedAccount[],
  nameOf: (address: string) => string | undefined,
): string | undefined {
  const key = recipient.trim().toLowerCase();
  const own = accounts.find((a) => a.address.toLowerCase() === key);
  return own ? own.label : nameOf(key);
}

/** Settings → Security; on (the default) until the stored value says off. */
function usePasswordRequired(): boolean {
  const [isPasswordRequired, setIsPasswordRequired] = useState(true);
  useEffect(() => {
    let isMounted = true;
    getSetting<boolean | undefined>("security.confirmPasswordOnSend")
      .then((stored) => {
        if (isMounted) setIsPasswordRequired(stored !== false);
      })
      .catch((err: unknown) => {
        console.error("Failed to read the send password setting", err);
      });
    return () => {
      isMounted = false;
    };
  }, []);
  return isPasswordRequired;
}

/**
 * Full-featured send modal supporting native CMU and ERC-20 token transfers.
 * Manages its own gas estimation state via a debounced side-effect and performs
 * strict balance and fee validation before signing. The lifecycle phases are:
 * idle → estimating → ready → pending confirmation → success / error.
 * @param props - The active account, wallet address, account list, and done handler.
 * @returns The rendered send modal body.
 */
function SendModal({
  activeAccount,
  activeWalletAddress,
  accounts,
  onDone,
}: SendModalProps): JSX.Element {
  const { t } = useTranslation();
  const sendTo = useWalletUiStore((s) => s.sendTo);
  const sendAmount = useWalletUiStore((s) => s.sendAmount);
  const sendGasPrice = useWalletUiStore((s) => s.sendGasPrice);
  const sendSelectedTokenAddress = useWalletUiStore(
    (s) => s.sendSelectedTokenAddress,
  );
  const sendLoading = useWalletUiStore((s) => s.sendLoading);
  const sendSuccess = useWalletUiStore((s) => s.sendSuccess);
  const setSendTo = useWalletUiStore((s) => s.setSendTo);
  const setSendAmount = useWalletUiStore((s) => s.setSendAmount);
  const setSendSelectedTokenAddress = useWalletUiStore(
    (s) => s.setSendSelectedTokenAddress,
  );
  const resetSendForm = useWalletUiStore((s) => s.resetSendForm);
  // A label only: the send below still goes to the address typed in.
  const nameOf = useAddressNameOf();
  const recipientName = nameRecipient(sendTo, accounts, nameOf);

  const { assets } = useWalletAssets(activeWalletAddress);
  const isPasswordRequired = usePasswordRequired();
  const [isConfirming, setIsConfirming] = useState(false);

  const options = sendableAssets(assets);
  const selectedToken: WalletAsset | null =
    options.find((a) => a.address === sendSelectedTokenAddress) ??
    options[0] ??
    null;
  const nativeBalance =
    assets.find((a) => a.address === NATIVE_ASSET_ADDRESS)?.balance ?? 0n;
  const isNative = selectedToken?.address === NATIVE_ASSET_ADDRESS;
  const estimate = useGasEstimation({
    sendTo,
    sendAmount,
    from: activeWalletAddress,
    asset: selectedToken,
    nativeBalance,
  });
  const { gasLimit, status: estimationStatus } = estimate;
  const feeWei =
    gasLimit && sendGasPrice ? gasLimit * BigInt(sendGasPrice) : null;
  const gasFeeFormatted =
    gasLimit && sendGasPrice ? formatGasFee(gasLimit, sendGasPrice) : null;

  const handleTokenSelect = (token: WalletAsset): void => {
    setSendSelectedTokenAddress(token.address);
    setSendAmount("");
    estimate.reset();
  };

  /**
   * Accepts digits with at most the asset's decimals as fraction digits.
   * @param value - The raw string from the amount field.
   */
  const handleAmountChange = (value: string): void => {
    if (!selectedToken) return;
    if (!amountInputPattern(selectedToken.decimals).test(value)) return;
    setSendAmount(value);
  };

  /**
   * Fills in the whole balance: for CMU minus the fee the send reserves
   * (gas limit × gas price), for a token all of it (the fee is paid in CMU).
   */
  const handleMaxAmount = (): void => {
    if (!selectedToken || !sendGasPrice) return;
    const reservedGas = isNative
      ? (gasLimit ?? applyGasBuffer(NATIVE_TRANSFER_GAS))
      : 0n;
    const max = maxSendAmount(
      selectedToken,
      reservedGas * BigInt(sendGasPrice),
    );
    setSendAmount(
      ethers.formatUnits(max, selectedToken.decimals).replace(/\.0$/, ""),
    );
  };

  const validateBeforeSend = (): string | null =>
    sendFormError(
      {
        sendTo,
        sendAmount,
        asset: selectedToken,
        nativeBalance,
        feeWei,
        feeCmu: gasFeeFormatted,
      },
      t,
    );

  const formError = validateBeforeSend();
  const canContinue =
    formError === null && estimationStatus === "ready" && !sendLoading;
  // Only explain a blocked "Continue" once there is something to judge.
  const formHint =
    sendTo && sendAmount && estimationStatus !== "estimating"
      ? formError
      : null;

  const handleConfirm = useSendSubmit({
    account: activeAccount,
    from: activeWalletAddress,
    accounts,
    asset: selectedToken,
    gasLimit,
    feeCmu: gasFeeFormatted,
    isPasswordRequired,
    validate: validateBeforeSend,
  });

  const summary: SendSummary | null =
    activeAccount && gasFeeFormatted
      ? {
          fromLabel: activeAccount.label,
          fromAddress: activeAccount.address,
          toAddress: sendTo,
          toName: recipientName,
          amount: sendAmount,
          symbol: selectedToken ? assetLabel(selectedToken) : "CMU",
          tokenAddress: selectedToken?.address ?? NATIVE_ASSET_ADDRESS,
          feeCmu: gasFeeFormatted,
          isNative,
        }
      : null;

  const handleBack = useCallback(
    () => setIsConfirming(false),
    [setIsConfirming],
  );

  const handleDone = (): void => {
    resetSendForm();
    onDone();
  };

  if (sendSuccess)
    return <SendSuccess txHash={sendSuccess} onDone={handleDone} />;

  return (
    <div className="p-8">
      <h3 className="text-xl font-bold text-slate-800 dark:text-gray-100 mb-1">
        {t("wallet:modals.send.title")}
      </h3>
      <p className="text-sm text-slate-500 dark:text-gray-400 mb-6">
        {t("wallet:modals.send.subtitle")}
      </p>

      <div className="space-y-5">
        <SendAssetPicker
          options={options}
          selected={selectedToken}
          isDisabled={sendLoading}
          onSelect={handleTokenSelect}
        />

        <SendFormFields
          sendTo={sendTo}
          recipientName={recipientName}
          sendAmount={sendAmount}
          symbol={selectedToken ? assetLabel(selectedToken) : "CMU"}
          isDisabled={sendLoading}
          isMaxDisabled={sendLoading || !selectedToken}
          onRecipientChange={setSendTo}
          onAmountChange={handleAmountChange}
          onMax={handleMaxAmount}
        />

        <SendFeeSummary
          status={estimationStatus}
          feeCmu={gasFeeFormatted}
          isNative={isNative}
          nativeBalance={nativeBalance}
          amount={sendAmount}
        />

        {formHint && (
          <div className="flex items-start gap-2 text-red-600 dark:text-red-500 bg-red-50 dark:bg-red-900/20 px-3 py-2.5 rounded-xl border border-red-100 dark:border-red-900/50">
            <AlertCircle
              width={14}
              height={14}
              className="flex-shrink-0 mt-0.5"
            />
            <p className="text-xs font-medium leading-relaxed">{formHint}</p>
          </div>
        )}

        <button
          onClick={() => setIsConfirming(true)}
          disabled={!canContinue}
          className="w-full py-3.5 bg-accent text-white font-bold rounded-xl shadow-sm shadow-accent/20 hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-4"
        >
          {t("wallet:modals.send.continueBtn")}
        </button>
      </div>

      {isConfirming && summary && (
        <SendConfirmModal
          summary={summary}
          isPasswordRequired={isPasswordRequired}
          onBack={handleBack}
          onConfirm={handleConfirm}
        />
      )}
    </div>
  );
}

export { SendModal };
export type { SendModalProps };
