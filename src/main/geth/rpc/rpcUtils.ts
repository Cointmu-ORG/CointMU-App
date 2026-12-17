import type { JsonRpcEnvelope } from "../../../bridge/types";
import { isPrivilegedNodeMethod } from "../../security/rpcMethodPolicy";
import { getServerRpc } from "../../serverRpc/serverRpc";
import { internalErrorEnvelope } from "./gethIpcClient";

/**
 * Dispatches a JSON-RPC 2.0 call and keeps the error object. Since 1.11 the
 * app runs no local node: reads go to the CointMU servers, anything else
 * (sends, signing, admin_* and miner_*) comes back as an error.
 * @param _rpcPort - Unused since 1.11; kept so the callers stay unchanged.
 * @param method - The JSON-RPC method name.
 * @param params - The ordered parameter array for the method.
 * @param timeoutMs - Optional deadline per server.
 * @returns The result or error envelope; never rejects.
 */
export async function callGethRpcRaw(
  _rpcPort: number,
  method: string,
  params: unknown[] = [],
  timeoutMs?: number,
): Promise<JsonRpcEnvelope> {
  if (isPrivilegedNodeMethod(method)) {
    return internalErrorEnvelope(`${method}: this version runs no local node`);
  }
  return getServerRpc().call(method, params, timeoutMs);
}

/**
 * Dispatches a JSON-RPC 2.0 call to the locally running Core-geth node.
 * Returns null on any network or RPC-level failure so callers can treat null as
 * the offline sentinel without wrapping every call in a try/catch.
 * @param {number} rpcPort - The resolved RPC port of the running Geth node.
 * @param {string} method - The JSON-RPC method name.
 * @param {unknown[]} params - The ordered parameter array for the method.
 * @param {number} [timeoutMs] - Optional deadline; an elapsed timeout yields null.
 * @returns {Promise<any>} The raw result from the RPC response, or null on failure.
 */
export async function callGethRpc(
  rpcPort: number,
  method: string,
  params: unknown[] = [],
  timeoutMs?: number,
): Promise<any> {
  const envelope = await callGethRpcRaw(rpcPort, method, params, timeoutMs);
  if ("error" in envelope) {
    console.warn(`[geth:rpc] ${method} error:`, envelope.error.message);
    return null;
  }
  return envelope.result;
}

/**
 * Converts a non-negative integer to a strictly formatted 0x-prefixed hexadecimal string.
 * @param {number} num - The integer to convert.
 * @returns {string} The hex string representation.
 */
export function toHex(num: number): string {
  return "0x" + Math.max(0, Math.floor(num)).toString(16);
}

/**
 * Safely parses a hex string to a number, returning 0 on any failure.
 * @param {string | undefined | null} val - The hex string to parse.
 * @returns {number} The parsed integer, or 0 when the value is missing or unparseable.
 */
export function safeParseHex(val: string | undefined | null): number {
  if (!val || typeof val !== "string") return 0;
  const parsed = parseInt(val, 16);
  return isNaN(parsed) ? 0 : parsed;
}
