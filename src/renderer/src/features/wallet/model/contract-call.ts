import i18next from "i18next";
import { call, createNodeProvider } from "@/shared/api";
import type { ApprovedWallet } from "./approve-send.hook";
import { applyGasBuffer, formatGasFee } from "./gas-estimation.hook";
import { readSigningContext } from "./signing-context";

/** A call another part of the app built; the wallet only signs it. */
export interface ContractCall {
  readonly to: string;
  /** Wei. */
  readonly value: bigint;
  readonly data: string;
  /** Replaces the buffered estimate when the call can cost more once mined. */
  readonly gasLimit?: bigint;
}

export interface ContractCallQuote {
  readonly gasLimit: bigint;
  readonly gasPriceHex: string;
  /** The highest fee, in CMU. */
  readonly feeCmu: string;
  /** Whether the sender can pay the value and the fee. */
  readonly isAffordable: boolean;
}

/**
 * @param from - The sender.
 * @param request - The call; the estimate runs it, so a call that would
 *   revert or that the sender cannot pay throws here.
 * @returns What the call costs.
 */
export async function quoteContractCall(
  from: string,
  request: ContractCall,
): Promise<ContractCallQuote> {
  const provider = createNodeProvider();
  const [estimate, balance, gasPriceHex] = await Promise.all([
    provider.estimateGas({ from, ...request }),
    provider.getBalance(from),
    call("eth_gasPrice", []),
  ]);
  if (!gasPriceHex) throw new Error(i18next.t("wallet:errors.unexpected"));
  const gasLimit = request.gasLimit ?? applyGasBuffer(estimate);
  const feeWei = gasLimit * BigInt(gasPriceHex);
  return {
    gasLimit,
    gasPriceHex,
    feeCmu: formatGasFee(gasLimit, gasPriceHex),
    isAffordable: balance >= request.value + feeWei,
  };
}

/**
 * @param wallet - The approved, unlocked sender.
 * @param request - The call.
 * @param quote - Its gas limit and price.
 * @returns The signed, serialized transaction; nothing is sent.
 * @throws {ChainMismatchError} When the server is on another chain.
 */
export async function signContractCall(
  wallet: ApprovedWallet,
  request: ContractCall,
  quote: ContractCallQuote,
): Promise<string> {
  const context = await readSigningContext(wallet.address);
  return wallet.signTransaction({
    ...request,
    ...context,
    gasLimit: quote.gasLimit,
    gasPrice: BigInt(quote.gasPriceHex),
  });
}
