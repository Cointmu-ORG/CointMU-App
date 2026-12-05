import type { JsonRpcEnvelope } from "../../bridge/types";
import { DEVNET_CHAIN_ID } from "./devnetConfig";

const HEX_QUANTITY = /^0x[0-9a-f]+$/i;
const HEX_RADIX = 16;

/** Outcome of the startup chain check: ok, or why the session must not run. */
export type DevnetChainCheck =
  { readonly isOk: true } | { readonly isOk: false; readonly reason: string };

/**
 * Asks the devnet node for eth_chainId and accepts only DEVNET_CHAIN_ID, so a
 * devnet session never signs or reads on another chain.
 * @param readChainId - Sends eth_chainId to the devnet RPC.
 * @returns isOk, or the reason the node was refused.
 */
export async function checkDevnetChain(
  readChainId: () => Promise<JsonRpcEnvelope>,
): Promise<DevnetChainCheck> {
  const envelope = await readChainId();
  if ("error" in envelope) {
    return {
      isOk: false,
      reason: `eth_chainId failed: ${envelope.error.message}`,
    };
  }
  const { result } = envelope;
  if (typeof result !== "string" || !HEX_QUANTITY.test(result)) {
    return { isOk: false, reason: "eth_chainId returned no chain id" };
  }
  const chainId = parseInt(result, HEX_RADIX);
  if (chainId !== DEVNET_CHAIN_ID) {
    return {
      isOk: false,
      reason: `the node is on chain ${chainId}, expected ${DEVNET_CHAIN_ID}`,
    };
  }
  return { isOk: true };
}
