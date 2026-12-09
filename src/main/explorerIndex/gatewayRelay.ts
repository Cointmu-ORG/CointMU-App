import type { JsonRpcEnvelope } from "../../bridge/types";
import { internalErrorEnvelope } from "../geth/rpc/gethIpcClient";
import { callGatewayRpc, type CallSelector } from "../network/gatewayRpc";
import type { RpcRequest } from "./blockSource";

const NO_SELECTOR = "No CointMU servers answer";

/**
 * Main's end of the index worker's gateway relay: every call goes through
 * the session's selector (chain check, failover, pinned session).
 * @param selector - The session's selector, or null before the gateways start.
 * @param requests - The worker's batch.
 * @returns One envelope per request, in order; never rejects for a gateway failure.
 */
export function relayGatewayBatch(
  selector: CallSelector | null,
  requests: readonly RpcRequest[],
): Promise<JsonRpcEnvelope[]> {
  if (selector === null) {
    return Promise.resolve(
      requests.map(() => internalErrorEnvelope(NO_SELECTOR)),
    );
  }
  return Promise.all(
    requests.map((request) =>
      callGatewayRpc(selector, request.method, request.params),
    ),
  );
}
