import { Transaction } from "ethers";
import { IpcErrorCode, type JsonRpcEnvelope } from "../../bridge/types";

/** Every geth method that broadcasts a signed transaction, its first param. */
const SEND_RAW_METHODS: ReadonlySet<string> = new Set([
  "eth_sendRawTransaction",
  "eth_sendRawTransactionSync",
]);
const JSON_RPC_INVALID_PARAMS = -32602;
const NO_CHAIN_ID = 0n;

/**
 * @param raw - A signed, serialized transaction.
 * @returns The chain ID it was signed for; null when it is not a hex string,
 *   does not decode, or is a pre-EIP-155 legacy tx that names no chain.
 */
export function rawTxChainId(raw: unknown): bigint | null {
  if (typeof raw !== "string") return null;
  try {
    const { chainId } = Transaction.from(raw);
    return chainId === NO_CHAIN_ID ? null : chainId;
  } catch {
    // Not a transaction ethers can decode: no chain to trust.
    return null;
  }
}

/**
 * Defense in depth for #188: main refuses to broadcast a raw transaction
 * signed for another chain, whoever built it (wallet, extension, dApp).
 * @param method - The JSON-RPC method about to be sent.
 * @param params - Its parameters.
 * @param chainId - The active profile's chain ID.
 * @returns A CHAIN_MISMATCH error envelope, or null to send it on.
 */
export function refuseForeignRawTx(
  method: string,
  params: readonly unknown[],
  chainId: number,
): JsonRpcEnvelope | null {
  if (!SEND_RAW_METHODS.has(method)) return null;
  if (rawTxChainId(params[0]) === BigInt(chainId)) return null;
  return {
    error: {
      code: JSON_RPC_INVALID_PARAMS,
      message: IpcErrorCode.CHAIN_MISMATCH,
    },
  };
}
