/**
 * What the wallet signed for main: a deposit or an exit request. The renderer
 * signs, so main checks the transaction before it sends it.
 */
import { Transaction } from "ethers";
import type { PreparedCall } from "../../bridge/validator-exit";
import { isTransactionKnown, type NodeRpc } from "./depositRecord";

export interface ExpectedCall {
  readonly transaction: PreparedCall;
  /** The address that must have signed. */
  readonly from: string;
  readonly chainId: number;
}

function decode(raw: string): Transaction | null {
  try {
    return Transaction.from(raw);
  } catch {
    // Not a transaction ethers can decode, so not the prepared one either.
    return null;
  }
}

/**
 * @param raw - The signed, serialized transaction.
 * @param expected - The call main prepared.
 * @returns The transaction hash; null unless `from` signed exactly that call
 *   on that chain.
 */
export function signedCallHash(
  raw: string,
  { transaction, from, chainId }: ExpectedCall,
): string | null {
  const tx = decode(raw);
  const isExpected =
    tx !== null &&
    tx.to?.toLowerCase() === transaction.to.toLowerCase() &&
    tx.value === BigInt(transaction.value) &&
    tx.data === transaction.data &&
    tx.chainId === BigInt(chainId) &&
    tx.from?.toLowerCase() === from.toLowerCase();
  return isExpected ? tx.hash : null;
}

export type SendResult =
  | { readonly kind: "sent" }
  /** No server has it. */
  | { readonly kind: "refused"; readonly reason: string }
  /** No server says whether it has it. */
  | { readonly kind: "unknown"; readonly reason: string };

/** Broadcasts a signed transaction. @returns What became of it. */
export async function sendSignedCall(
  rpc: NodeRpc,
  signed: { readonly raw: string; readonly txHash: string },
): Promise<SendResult> {
  const sent = await rpc("eth_sendRawTransaction", [signed.raw]);
  if ("result" in sent) return { kind: "sent" };
  // A server can take the transaction and still fail to answer.
  const isKnown = await isTransactionKnown(rpc, signed.txHash);
  if (isKnown === true) return { kind: "sent" };
  const reason = sent.error.message;
  return { kind: isKnown === null ? "unknown" : "refused", reason };
}
