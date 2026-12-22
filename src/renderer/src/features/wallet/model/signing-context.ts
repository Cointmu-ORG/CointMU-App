import { call } from "@/shared/api";
import { resolveSigningChainId } from "./signing-chain";

const HEX_RADIX = 16;

export interface SigningContext {
  readonly nonce: number;
  readonly chainId: number;
}

/**
 * @param from - The sender.
 * @returns Its next mined nonce and the profile's chain ID.
 * @throws {ChainMismatchError} When the server is on another chain.
 */
export async function readSigningContext(
  from: string,
): Promise<SigningContext> {
  const nonceHex = await call("eth_getTransactionCount", [from, "latest"]);
  const chainId = resolveSigningChainId(
    window.systemInfo?.chainId,
    await call("eth_chainId", []),
  );
  return { nonce: parseInt(nonceHex, HEX_RADIX), chainId };
}
