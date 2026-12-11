import type { TFunction } from "i18next";
import { dispatchNotification } from "@/entities/notification";
import {
  executeErc20Transfer,
  executeNativeTransfer,
  type resolveWallet,
} from "@/features/wallet";
import { call, waitForTransactionReceipt } from "@/shared/api";
import type { PendingTransaction } from "@/shared/model";
import { assetLabel } from "../lib/wallet-assets.util";
import { resolveSigningChainId } from "./signing-chain";
import { NATIVE_ASSET_ADDRESS, type WalletAsset } from "./wallet-asset.types";

export interface TransferRequest {
  readonly wallet: Awaited<ReturnType<typeof resolveWallet>>;
  readonly from: string;
  readonly to: string;
  readonly amount: string;
  readonly asset: WalletAsset;
  readonly gasLimit: bigint;
  readonly gasPriceHex: string;
  /** The fee in CMU as shown, for the pending entry. */
  readonly feeCmu: string | null;
}

/**
 * Signs and broadcasts the transfer at the sender's next nonce, on the chain
 * the profile names.
 * @returns The pending transaction to list until it is mined.
 * @throws When the chain does not match or the broadcast fails.
 */
export async function submitTransfer(
  request: TransferRequest,
): Promise<PendingTransaction> {
  const { wallet, from, to, amount, asset, gasLimit } = request;
  const nonceHex = await call("eth_getTransactionCount", [from, "latest"]);
  const chainId = resolveSigningChainId(
    window.systemInfo?.chainId,
    await call("eth_chainId", []),
  );
  const nonce = parseInt(nonceHex, 16);
  const gasPriceToUse = request.gasPriceHex || "0";
  const isNative = asset.address === NATIVE_ASSET_ADDRESS;
  const hash = isNative
    ? await executeNativeTransfer(
        wallet,
        to,
        amount,
        gasLimit,
        gasPriceToUse,
        nonce,
        chainId,
      )
    : await executeErc20Transfer(
        wallet,
        asset.address,
        to,
        amount,
        asset.decimals,
        gasLimit,
        gasPriceToUse,
        nonce,
        chainId,
      );
  return {
    hash,
    from,
    to,
    amount: parseFloat(amount),
    ...(isNative
      ? {}
      : { token: { address: asset.address, symbol: assetLabel(asset) } }),
    timestamp: Date.now(),
    gas: parseFloat(request.feeCmu ?? "0"),
  };
}

export interface ReceiptWatch {
  readonly sent: PendingTransaction;
  /** "1.5 CMU": what the notification names. */
  readonly sentLabel: string;
  readonly t: TFunction;
  readonly removePending: (hash: string) => void;
  /** Reloads balances once the transaction is mined or has failed. */
  readonly refresh: () => Promise<void>;
}

/** Notifies once the sent transaction is mined or has failed. */
export function announceReceipt(watch: ReceiptWatch): void {
  const { sent, sentLabel, t } = watch;
  const shortTo = `${sent.to.slice(0, 6)}...${sent.to.slice(-4)}`;
  const text = { asset: sentLabel, to: shortTo };
  const notify = (title: string, description: string) => {
    watch.removePending(sent.hash);
    dispatchNotification("transaction", title, description, {
      hash: sent.hash,
    });
    return watch.refresh();
  };
  void waitForTransactionReceipt(sent.hash, { confirmations: 1 })
    .then(() =>
      notify(
        t("wallet:modals.send.notifConfirmedTitle"),
        t("wallet:modals.send.notifConfirmedDesc", text),
      ),
    )
    .catch(() =>
      notify(
        t("wallet:modals.send.notifFailedTitle"),
        t("wallet:modals.send.notifFailedDesc", text),
      ),
    );
}
