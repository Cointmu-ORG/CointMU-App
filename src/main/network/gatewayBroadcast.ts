import { Transaction } from "ethers";
import type { JsonRpcEnvelope } from "../../bridge/types";
import type { EndpointSelector } from "./endpointSelector";
import type { CheckedPair } from "./finalizedCrossCheck";
import {
  GatewayUnreachableError,
  postJsonRpc,
  type RoutedEndpoint,
} from "./gatewayHttp";

/** A gateway that already has the transaction, or has mined it. */
const BENIGN_BROADCAST_ERROR = /already known|known transaction|nonce too low/i;

export type BroadcastSelector = Pick<
  EndpointSelector,
  "reportExecutionFailure" | "reportExecutionSuccess"
>;

/** A gateway's answer, or null when it did not answer. */
type Reply = JsonRpcEnvelope | null;

async function sendTo(
  selector: BroadcastSelector,
  endpoint: RoutedEndpoint,
  method: string,
  params: readonly unknown[],
  timeoutMs: number,
): Promise<Reply> {
  try {
    const reply = await postJsonRpc(endpoint, method, params, timeoutMs);
    selector.reportExecutionSuccess(endpoint.id);
    return reply;
  } catch (err) {
    if (!(err instanceof GatewayUnreachableError)) throw err;
    selector.reportExecutionFailure(endpoint.id);
    return null;
  }
}

const isAccepted = (reply: Reply): reply is JsonRpcEnvelope =>
  reply !== null && "result" in reply;

/**
 * The first accepted reply as soon as it arrives, so a slow second gateway
 * never holds up a send; it finishes in the background. Every reply once
 * all have settled, when none was accepted.
 */
function firstAcceptedOrAll(
  sends: readonly Promise<Reply>[],
): Promise<JsonRpcEnvelope | Reply[]> {
  return new Promise((resolve, reject) => {
    for (const send of sends) {
      send.then((reply) => {
        if (isAccepted(reply)) resolve(reply);
      }, reject);
    }
    Promise.all(sends).then(resolve, reject);
  });
}

const isBenign = (reply: Reply): boolean =>
  reply !== null &&
  "error" in reply &&
  BENIGN_BROADCAST_ERROR.test(reply.error.message);

function hashOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    return Transaction.from(raw).hash;
  } catch {
    // Not a transaction ethers can decode: there is no hash to look up.
    return null;
  }
}

async function findByHash(
  selector: BroadcastSelector,
  endpoint: RoutedEndpoint,
  hash: string,
  timeoutMs: number,
): Promise<Reply> {
  const found = await sendTo(
    selector,
    endpoint,
    "eth_getTransactionByHash",
    [hash],
    timeoutMs,
  );
  const isFound = found !== null && "result" in found && found.result !== null;
  return isFound ? { result: hash } : null;
}

/**
 * "already known" or "nonce too low" may mean a gateway has this very
 * transaction; it counts as sent once any gateway that said so finds it by
 * hash. All are asked at once, since one may be slower to index.
 */
async function findSent(
  selector: BroadcastSelector,
  endpoints: readonly RoutedEndpoint[],
  raw: unknown,
  timeoutMs: number,
): Promise<Reply> {
  const hash = hashOf(raw);
  if (hash === null) return null;
  const found = await firstAcceptedOrAll(
    endpoints.map((endpoint) =>
      findByHash(selector, endpoint, hash, timeoutMs),
    ),
  );
  return Array.isArray(found) ? null : found;
}

/**
 * Broadcasts a signed transaction to two gateways at once (design 1.3); a
 * raw transaction is idempotent. The first hash either gateway returns
 * wins. A gateway that already has it counts as sent once it finds it by
 * hash. Only when both refuse for real is the selected gateway's error
 * returned.
 * @param selector - Told which gateways answered.
 * @param pair - The selected gateway and a second healthy one.
 * @param params - The eth_sendRawTransaction parameters.
 * @param timeoutMs - The deadline per gateway.
 * @returns The hash or the error envelope; null when neither answered.
 */
export async function broadcastToPair(
  selector: BroadcastSelector,
  pair: CheckedPair,
  params: readonly unknown[],
  timeoutMs: number,
): Promise<Reply> {
  const endpoints = [pair.primary, pair.secondary];
  const sends = endpoints.map((endpoint) =>
    sendTo(selector, endpoint, "eth_sendRawTransaction", params, timeoutMs),
  );
  const replies = await firstAcceptedOrAll(sends);
  if (!Array.isArray(replies)) return replies;
  const benign = endpoints.filter((_, at) => isBenign(replies[at]));
  if (benign.length > 0) {
    const sent = await findSent(selector, benign, params[0], timeoutMs);
    if (sent !== null) return sent;
  }
  return replies.find((reply) => reply !== null) ?? null;
}
