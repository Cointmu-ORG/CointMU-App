import type { JsonRpcEnvelope } from "../../../bridge/types";
import {
  GatewayUnreachableError,
  postJsonRpc,
} from "../../network/gatewayHttp";
import { isPublicReadMethod } from "../../security/rpcMethodPolicy";
import { getRpcPort } from "../process/ports";
import { GethUnreachableError, requestGethIpc } from "./gethIpcClient";
import { getConfiguredGethIpcPath } from "./rpcUtils";

const JSON_RPC_METHOD_NOT_FOUND = -32601;
/** HTTP refuses these; one call per socket would confirm them for nothing. */
const SUBSCRIPTION_METHODS: ReadonlySet<string> = new Set([
  "eth_subscribe",
  "eth_unsubscribe",
]);

/** geth's HTTP RPC on this computer, whatever a dev run's env names. */
export function localGethHttpUrl(): string {
  return `http://127.0.0.1:${getRpcPort()}`;
}

/**
 * Asks the app's own geth, never a server. It goes over the private IPC
 * endpoint, which stays on when the user turns HTTP RPC off; loopback HTTP is
 * only for a geth that got no IPC endpoint. IPC serves every namespace, so
 * only the ones the HTTP endpoint would serve pass.
 * @param method - An eth_, net_ or web3_ method that does not sign.
 * @param params - Its parameters.
 * @param timeoutMs - Deadline for the call.
 * @returns geth's result or error.
 * @throws {GatewayUnreachableError} When geth gave no usable answer.
 */
export async function callLocalGeth(
  method: string,
  params: readonly unknown[],
  timeoutMs: number,
): Promise<JsonRpcEnvelope> {
  if (!isPublicReadMethod(method) || SUBSCRIPTION_METHODS.has(method)) {
    return {
      error: {
        code: JSON_RPC_METHOD_NOT_FOUND,
        message: `Method ${method} is not available`,
      },
    };
  }
  const ipcPath = getConfiguredGethIpcPath();
  if (ipcPath === null) {
    const url = localGethHttpUrl();
    return postJsonRpc(
      { id: "local geth", rpcUrl: url, beaconUrl: url, fetch },
      method,
      params,
      timeoutMs,
    );
  }
  try {
    return await requestGethIpc(ipcPath, method, params, timeoutMs);
  } catch (err) {
    if (!(err instanceof GethUnreachableError)) throw err;
    throw new GatewayUnreachableError(err.message);
  }
}
