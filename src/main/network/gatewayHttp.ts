import type { JsonRpcEnvelope, JsonRpcErrorObject } from "../../bridge/types";

const JSON_RPC_VERSION = "2.0";

/** A gateway as the selector uses it: origins plus the fetch that reaches it. */
export interface RoutedEndpoint {
  readonly id: string;
  readonly rpcUrl: string;
  readonly beaconUrl: string;
  /** The pinned gateway session's fetch, or plain fetch for a dev-run endpoint. */
  readonly fetch: typeof fetch;
  /**
   * Sends JSON-RPC in place of fetch and rpcUrl: the local geth's IPC.
   * Rejects with GatewayUnreachableError when there is no usable answer.
   */
  readonly callRpc?: (
    method: string,
    params: readonly unknown[],
    timeoutMs: number,
  ) => Promise<JsonRpcEnvelope>;
}

/** The gateway did not answer usefully: transport error, timeout, HTTP error or no JSON. */
export class GatewayUnreachableError extends Error {
  override name = "GatewayUnreachableError";
}

let nextRequestId = 1;

/** @returns The 2xx answer. */
async function request(
  endpoint: RoutedEndpoint,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  let response: Response;
  try {
    response = await endpoint.fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new GatewayUnreachableError(
      `${endpoint.id} unreachable: ${(err as Error).message}`,
    );
  }
  if (!response.ok) {
    throw new GatewayUnreachableError(
      `${endpoint.id} answered HTTP ${response.status}`,
    );
  }
  return response;
}

async function readJson(
  endpoint: RoutedEndpoint,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<unknown> {
  const response = await request(endpoint, url, init, timeoutMs);
  try {
    return await response.json();
  } catch {
    throw new GatewayUnreachableError(`${endpoint.id} answered with no JSON`);
  }
}

/**
 * Sends one JSON-RPC call to a gateway.
 * @returns The node's result or error envelope.
 * @throws {GatewayUnreachableError} When the gateway itself did not answer.
 */
export async function postJsonRpc(
  endpoint: RoutedEndpoint,
  method: string,
  params: readonly unknown[],
  timeoutMs: number,
): Promise<JsonRpcEnvelope> {
  if (endpoint.callRpc) return endpoint.callRpc(method, params, timeoutMs);
  const body = JSON.stringify({
    jsonrpc: JSON_RPC_VERSION,
    id: nextRequestId++,
    method,
    params,
  });
  const json = await readJson(
    endpoint,
    endpoint.rpcUrl,
    { method: "POST", headers: { "Content-Type": "application/json" }, body },
    timeoutMs,
  );
  if (typeof json !== "object" || json === null) {
    throw new GatewayUnreachableError(`${endpoint.id} answered no envelope`);
  }
  if ("error" in json && isErrorObject(json.error))
    return { error: json.error };
  return { result: "result" in json ? (json.result ?? null) : null };
}

function isErrorObject(value: unknown): value is JsonRpcErrorObject {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof value.code === "number" &&
    "message" in value &&
    typeof value.message === "string"
  );
}

/**
 * Posts JSON to a beacon API route that answers without a body.
 * @throws {GatewayUnreachableError} Unless the server answers 2xx.
 */
export async function postBeacon(
  endpoint: RoutedEndpoint,
  path: string,
  body: unknown,
  timeoutMs: number,
): Promise<void> {
  await request(
    endpoint,
    `${endpoint.beaconUrl}${path}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    timeoutMs,
  );
}

/**
 * Reads one beacon API route and returns its `data` field.
 * @throws {GatewayUnreachableError} On any transport or format failure.
 */
export async function getBeaconData(
  endpoint: RoutedEndpoint,
  path: string,
  timeoutMs: number,
): Promise<unknown> {
  const json = await readJson(
    endpoint,
    `${endpoint.beaconUrl}${path}`,
    { method: "GET" },
    timeoutMs,
  );
  if (typeof json !== "object" || json === null || !("data" in json)) {
    throw new GatewayUnreachableError(`${endpoint.id} ${path} has no data`);
  }
  return json.data;
}
