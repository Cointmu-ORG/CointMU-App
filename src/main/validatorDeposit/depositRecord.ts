/**
 * The deposit this install sent, so it never sends a second one. It lives in
 * the `validator` store section, which the settings IPC refuses.
 */
import type { JsonRpcEnvelope } from "../../bridge/types";
import { DepositState } from "../../bridge/validator-deposit";
import {
  KeyRecordError,
  type KeyStore,
  VALIDATOR_SECTION,
} from "../validatorKeys/keyRecord";

export const DEPOSIT_RECORD_KEY = `${VALIDATOR_SECTION}.deposit`;

const RECEIPT_SUCCESS = "0x1";

export interface DepositRecord {
  readonly pubkey: string;
  readonly txHash: string;
  readonly from: string;
  readonly sentAtMs: number;
}

export type NodeRpc = (
  method: string,
  params: unknown[],
) => Promise<JsonRpcEnvelope>;

function isDepositRecord(value: unknown): value is DepositRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.pubkey === "string" &&
    typeof record.txHash === "string" &&
    typeof record.from === "string" &&
    typeof record.sentAtMs === "number"
  );
}

function readDepositRecord(store: KeyStore): DepositRecord | null {
  const value = store.get(DEPOSIT_RECORD_KEY) ?? null;
  if (value === null) return null;
  if (isDepositRecord(value)) return value;
  throw new KeyRecordError("The stored deposit record is malformed");
}

export function writeDepositRecord(
  store: KeyStore,
  record: DepositRecord | null,
): void {
  store.set(DEPOSIT_RECORD_KEY, record);
}

/** @returns Whether a server has the transaction; null when none can say. */
export async function isTransactionKnown(
  rpc: NodeRpc,
  txHash: string,
): Promise<boolean | null> {
  const found = await rpc("eth_getTransactionByHash", [txHash]);
  return "result" in found ? found.result !== null : null;
}

/**
 * A reverted transaction counts as not sent, and so does an unknown one of
 * the active account. A new deposit is safe then: the same account signs at
 * its next mined nonce, so a lost transaction and its replacement cannot both
 * be mined. Another account's nonce gives no such guarantee.
 * @param store - The settings store.
 * @param rpc - A node call.
 * @param subject - The key of this install and the active account.
 * @returns What became of the recorded deposit; PENDING when no server can say.
 * @throws {KeyRecordError} When the stored record is malformed.
 */
export async function readDepositState(
  store: KeyStore,
  rpc: NodeRpc,
  {
    pubkey,
    wallet,
  }: { readonly pubkey: string; readonly wallet: string | null },
): Promise<DepositState> {
  const record = readDepositRecord(store);
  if (record === null || record.pubkey !== pubkey) return DepositState.NOT_SENT;
  const receipt = await rpc("eth_getTransactionReceipt", [record.txHash]);
  if (!("result" in receipt)) return DepositState.PENDING;
  if (receipt.result !== null) {
    const { status } = receipt.result as { readonly status?: unknown };
    return status === RECEIPT_SUCCESS
      ? DepositState.INCLUDED
      : DepositState.NOT_SENT;
  }
  const isSameSender = record.from.toLowerCase() === wallet?.toLowerCase();
  const isKnown = await isTransactionKnown(rpc, record.txHash);
  return isKnown === false && isSameSender
    ? DepositState.NOT_SENT
    : DepositState.PENDING;
}
