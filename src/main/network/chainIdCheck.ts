import type { JsonRpcEnvelope } from "../../bridge/types";

const HEX_QUANTITY = /^0x[0-9a-f]+$/i;
const HEX_RADIX = 16;

/** Outcome of a chain check: ok, or why the node must not be used. */
export type ChainIdCheck =
  { readonly isOk: true } | { readonly isOk: false; readonly reason: string };

/**
 * Asks a node for eth_chainId and accepts only the profile's chain, so the
 * app never signs or reads on another chain.
 * @param readChainId - Sends eth_chainId to the node.
 * @param expectedChainId - The active profile's chain ID.
 * @returns isOk, or the reason the node was refused.
 */
export async function checkChainId(
  readChainId: () => Promise<JsonRpcEnvelope>,
  expectedChainId: number,
): Promise<ChainIdCheck> {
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
  if (chainId !== expectedChainId) {
    return {
      isOk: false,
      reason: `the node is on chain ${chainId}, expected ${expectedChainId}`,
    };
  }
  return { isOk: true };
}
