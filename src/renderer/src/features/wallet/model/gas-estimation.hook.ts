import { useCallback, useEffect, useState } from "react";
import { ethers } from "ethers";
import {
  estimateErc20TransferGas,
  estimateNativeTransferGas,
} from "@/features/wallet";
import {
  GAS_BUFFER_DIVISOR,
  GAS_BUFFER_MULTIPLIER,
  GAS_ESTIMATION_DEBOUNCE_MS,
} from "../config/wallet.constants";
import { SendAmountError, validateSendAmount } from "../lib/send-amount.util";
import { NATIVE_ASSET_ADDRESS, type WalletAsset } from "./wallet-asset.types";

/** Gas of a plain CMU transfer, before the buffer; used by Max until an estimate exists. */
export const NATIVE_TRANSFER_GAS = 21_000n;

export type EstimationStatus = "idle" | "estimating" | "ready" | "error";

/**
 * Applies a 20% buffer to a gas estimate to reduce the risk of out-of-gas errors.
 * @param estimate - The raw gas estimate from the provider.
 * @returns The buffered gas limit as a bigint.
 */
export function applyGasBuffer(estimate: bigint): bigint {
  return (estimate * GAS_BUFFER_MULTIPLIER) / GAS_BUFFER_DIVISOR;
}

/**
 * Formats a gas fee bigint (in wei) to a human-readable CMU string.
 * @param gasLimit - The estimated gas limit.
 * @param gasPriceHex - The current gas price as a hex string.
 * @returns A formatted string like '0.000042 CMU'.
 */
export function formatGasFee(gasLimit: bigint, gasPriceHex: string): string {
  const feeWei = gasLimit * BigInt(gasPriceHex);
  return parseFloat(ethers.formatEther(feeWei)).toFixed(8);
}

export interface GasEstimateInput {
  readonly sendTo: string;
  readonly sendAmount: string;
  readonly from: string | null;
  readonly asset: WalletAsset | null;
  readonly nativeBalance: bigint;
}

/**
 * Estimates the send's gas limit, debounced, whenever the form changes.
 * @param input - The form and the sender's CMU balance.
 * @returns The buffered gas limit, the estimate's state, and a reset.
 */
export function useGasEstimation(input: GasEstimateInput) {
  const { sendTo, sendAmount, from, asset, nativeBalance } = input;
  const [gasLimit, setGasLimit] = useState<bigint | null>(null);
  const [status, setStatus] = useState<EstimationStatus>("idle");
  const isNative = asset?.address === NATIVE_ASSET_ADDRESS;

  const reset = useCallback(() => {
    setGasLimit(null);
    setStatus("idle");
  }, []);

  const runEstimation = useCallback(async () => {
    if (!sendTo || !sendAmount || !from || !asset) return reset();
    if (!ethers.isAddress(sendTo)) return reset();
    const amountCheck = {
      asset,
      amountText: sendAmount,
      nativeBalance,
      feeWei: 0n,
    };
    if (validateSendAmount(amountCheck) === SendAmountError.INVALID_AMOUNT)
      return reset();

    setStatus("estimating");
    try {
      const raw = isNative
        ? await estimateNativeTransferGas(
            from,
            sendTo,
            ethers.parseEther(sendAmount),
          )
        : await estimateErc20TransferGas(
            asset.address,
            from,
            sendTo,
            sendAmount,
            asset.decimals,
          );
      setGasLimit(applyGasBuffer(raw));
      setStatus("ready");
    } catch {
      setGasLimit(null);
      setStatus("error");
    }
  }, [sendTo, sendAmount, from, asset, isNative, nativeBalance, reset]);

  useEffect(() => {
    const timer = setTimeout(runEstimation, GAS_ESTIMATION_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [runEstimation]);

  return { gasLimit, status, reset };
}
