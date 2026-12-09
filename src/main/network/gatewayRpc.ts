import type { JsonRpcEnvelope } from "../../bridge/types";
import { internalErrorEnvelope } from "../geth/rpc/gethIpcClient";
import type { EndpointSelector } from "./endpointSelector";
import { GatewayUnreachableError, postJsonRpc } from "./gatewayHttp";
import { broadcastToPair } from "./gatewayBroadcast";
import { checkedPair } from "./finalizedCrossCheck";

/** Design 1.2: today's GETH_IPC_DEFAULT_TIMEOUT_MS. */
export const RPC_READ_TIMEOUT_MS = 10_000;
export const BROADCAST_TIMEOUT_MS = 15_000;
/** The first try plus one retry on the next gateway. */
const MAX_ATTEMPTS = 2;
const BROADCAST_METHOD = "eth_sendRawTransaction";
const NO_GATEWAY = "No CointMU servers answer";

let activeSelector: EndpointSelector | null = null;

/**
 * Makes gateway calls (rpcUtils, the beacon client) use this selector;
 * gatewayService.ts sets it for a devnet session.
 * @param selector - The session's selector, or null for the local node.
 */
export function setGatewaySelector(selector: EndpointSelector | null): void {
  activeSelector = selector;
}

/** @returns The session's selector, or null when calls go to the local node. */
export function getGatewaySelector(): EndpointSelector | null {
  return activeSelector;
}

export type CallSelector = Pick<
  EndpointSelector,
  | "executionEndpoint"
  | "executionPair"
  | "reportExecutionFailure"
  | "reportExecutionSuccess"
>;

/**
 * @param method - The JSON-RPC method.
 * @returns Its deadline: a broadcast waits longer than a read.
 */
export function timeoutFor(method: string): number {
  return method === BROADCAST_METHOD
    ? BROADCAST_TIMEOUT_MS
    : RPC_READ_TIMEOUT_MS;
}

/**
 * Sends one JSON-RPC call through the selected gateway. When the gateway
 * does not answer, the selector moves on (with its chain check) and the call
 * is tried once more there. A node error is an answer and is returned as is.
 * A raw transaction goes to two gateways when a second healthy one exists
 * (design 1.3).
 * @param selector - The session's endpoint selector.
 * @param method - The JSON-RPC method.
 * @param params - Its parameters.
 * @param timeoutMs - Deadline per try; timeoutFor(method) when absent.
 * @returns The result or error envelope; a gateway failure never rejects.
 */
export async function callGatewayRpc(
  selector: CallSelector,
  method: string,
  params: readonly unknown[],
  timeoutMs: number = timeoutFor(method),
): Promise<JsonRpcEnvelope> {
  if (method === BROADCAST_METHOD) {
    const pair = checkedPair(await selector.executionPair());
    if (pair !== null) {
      const reply = await broadcastToPair(selector, pair, params, timeoutMs);
      // Neither answered: both are reported, so the loop tries the next one.
      if (reply !== null) return reply;
    }
  }
  let lastFailure = NO_GATEWAY;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const endpoint = await selector.executionEndpoint();
    if (endpoint === null) break;
    try {
      const envelope = await postJsonRpc(endpoint, method, params, timeoutMs);
      selector.reportExecutionSuccess(endpoint.id);
      return envelope;
    } catch (err) {
      if (!(err instanceof GatewayUnreachableError)) throw err;
      selector.reportExecutionFailure(endpoint.id);
      lastFailure = `${NO_GATEWAY}: ${err.message}`;
    }
  }
  return internalErrorEnvelope(lastFailure);
}
