import i18next from "i18next";
import { getSessionPassword, decryptSecret } from "@/entities/wallet";
import type { DerivedAccount } from "@/entities/account";
import { ethers } from "ethers";
import { STANDARD_ERC20_ABI } from "./token.service";
import { call, createNodeProvider, getSetting } from "@/shared/api";
import { IpcErrorCode } from "@bridge/types";
import { ChainMismatchError } from "../model/signing-chain";

const UNKNOWN_CHAIN = "?";

/**
 * Resolves the local node provider, relayed through the main process.
 * @returns A configured ethers provider instance.
 */
function getProvider(): ethers.JsonRpcApiProvider {
  return createNodeProvider();
}

/**
 * Decrypts the private key for the given account and returns a connected signer.
 * Supports both HD wallet phrases and accounts with individually encrypted keys.
 * @param activeAccount - The derived account record to unlock.
 * @param password - The session password used for decryption.
 * @returns A promise resolving to a connected ethers Wallet signer.
 * @throws Error when the wallet is locked or credentials cannot be decrypted.
 */
export async function resolveWallet(
  activeAccount: DerivedAccount,
  password: string,
): Promise<ethers.Wallet | ethers.HDNodeWallet> {
  const provider = getProvider();

  if (activeAccount.encryptedKey) {
    const secret = await decryptSecret(activeAccount.encryptedKey, password);
    return new ethers.Wallet(secret, provider);
  }

  const encryptedPayload = await getSetting<string | null>("encryptedPayload");
  if (!encryptedPayload)
    throw new Error(i18next.t("wallet:errors.notUnlocked"));

  const secretKey = await decryptSecret(encryptedPayload, password);

  if (secretKey.split(" ").length === 12) {
    return ethers.HDNodeWallet.fromPhrase(
      secretKey,
      undefined,
      `m/44'/60'/0'/0/${activeAccount.index}`,
    ).connect(provider);
  }

  return new ethers.Wallet(secretKey, provider);
}

/**
 * Estimates the gas required for a native-coin transfer.
 * @param from - The sender address.
 * @param to - The recipient address.
 * @param value - The transfer value in wei.
 * @returns A promise resolving to the estimated gas limit as a bigint.
 */
export async function estimateNativeTransferGas(
  from: string,
  to: string,
  value: bigint,
): Promise<bigint> {
  const provider = getProvider();
  return provider.estimateGas({ from, to, value });
}

/**
 * Estimates the gas required for an ERC-20 token transfer.
 * @param contractAddress - The ERC-20 contract address.
 * @param from - The sender address.
 * @param to - The recipient address.
 * @param amount - The token amount in human-readable units.
 * @param decimals - The token decimal places.
 * @returns A promise resolving to the estimated gas limit as a bigint.
 */
export async function estimateErc20TransferGas(
  contractAddress: string,
  from: string,
  to: string,
  amount: string,
  decimals: number,
): Promise<bigint> {
  const provider = getProvider();
  const iface = new ethers.Interface(STANDARD_ERC20_ABI);
  const data = iface.encodeFunctionData("transfer", [
    to,
    ethers.parseUnits(amount, decimals),
  ]);
  return provider.estimateGas({ from, to: contractAddress, data });
}

/**
 * Signs and broadcasts a native-coin transfer as a raw transaction.
 * @param wallet - The connected signer.
 * @param to - The recipient address.
 * @param amount - The transfer amount in CMU (ether units).
 * @param gasLimit - The gas limit bigint from estimation.
 * @param gasPrice - The gas price as a hex string from the node.
 * @param nonce - The sender nonce.
 * @param chainId - The network chain ID.
 * @returns A promise resolving to the broadcast transaction hash.
 * @throws Error when the node rejects or returns a malformed hash.
 */
export async function executeNativeTransfer(
  wallet: ethers.Wallet | ethers.HDNodeWallet,
  to: string,
  amount: string,
  gasLimit: bigint,
  gasPrice: string,
  nonce: number,
  chainId: number,
): Promise<string> {
  const tx = {
    to,
    value: ethers.parseEther(amount),
    gasLimit,
    gasPrice: BigInt(gasPrice),
    nonce,
    chainId,
  };

  const signedTx = await wallet.signTransaction(tx);
  const txHash = await call("eth_sendRawTransaction", [signedTx]);

  if (!txHash || !txHash.startsWith("0x")) {
    throw new Error("Node returned an invalid transaction hash.");
  }

  return txHash;
}

/**
 * Signs and broadcasts an ERC-20 token transfer as a raw transaction.
 * @param wallet - The connected signer.
 * @param contractAddress - The ERC-20 contract address.
 * @param to - The recipient address.
 * @param amount - The token amount in human-readable units.
 * @param decimals - The token decimal places.
 * @param gasLimit - The gas limit bigint from estimation.
 * @param gasPrice - The gas price as a hex string from the node.
 * @param nonce - The sender nonce.
 * @param chainId - The network chain ID.
 * @returns A promise resolving to the broadcast transaction hash.
 * @throws Error when the node rejects or returns a malformed hash.
 */
export async function executeErc20Transfer(
  wallet: ethers.Wallet | ethers.HDNodeWallet,
  contractAddress: string,
  to: string,
  amount: string,
  decimals: number,
  gasLimit: bigint,
  gasPrice: string,
  nonce: number,
  chainId: number,
): Promise<string> {
  const iface = new ethers.Interface(STANDARD_ERC20_ABI);
  const data = iface.encodeFunctionData("transfer", [
    to,
    ethers.parseUnits(amount, decimals),
  ]);

  const tx = {
    to: contractAddress,
    value: 0n,
    data,
    gasLimit,
    gasPrice: BigInt(gasPrice),
    nonce,
    chainId,
  };

  const signedTx = await wallet.signTransaction(tx);
  const txHash = await call("eth_sendRawTransaction", [signedTx]);

  if (!txHash || !txHash.startsWith("0x")) {
    throw new Error("Node returned an invalid transaction hash.");
  }

  return txHash;
}

/**
 * Retrieves the session password and throws if the wallet is locked.
 * @returns The active session password string.
 * @throws Error when no active session password is found.
 */
export function requireSessionPassword(): string {
  const password = getSessionPassword();
  if (!password) throw new Error(i18next.t("wallet:index.walletLocked"));
  return password;
}

/**
 * Parses a blockchain error into a human-readable message, extracting
 * revert reasons, out-of-gas indicators, or user-rejection signals.
 * @param error - The caught error from an ethers or RPC operation.
 * @returns A concise, user-facing error string.
 */
export function parseTransferError(error: unknown): string {
  if (!(error instanceof Error)) return i18next.t("wallet:errors.unexpected");
  // The wallet (ChainMismatchError) or main (a raw tx for another chain).
  if (error.message === IpcErrorCode.CHAIN_MISMATCH) {
    const reported =
      error instanceof ChainMismatchError && error.reported !== null
        ? error.reported
        : UNKNOWN_CHAIN;
    return i18next.t("common:errors.CHAIN_MISMATCH", { reported });
  }

  const msg = error.message.toLowerCase();

  if (msg.includes("insufficient funds"))
    return i18next.t("wallet:errors.insufficientFunds");
  if (msg.includes("out of gas")) return i18next.t("wallet:errors.outOfGas");
  if (msg.includes("nonce too low"))
    return i18next.t("wallet:errors.nonceConflict");
  if (msg.includes("revert")) return i18next.t("wallet:errors.reverted");
  if (msg.includes("user rejected") || msg.includes("user denied"))
    return i18next.t("wallet:errors.rejected");
  if (msg.includes("invalid transaction hash"))
    return i18next.t("wallet:errors.nodeRejected");

  return error.message;
}
