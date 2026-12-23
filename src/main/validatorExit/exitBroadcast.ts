import { ValidatorKeyErrorCode } from "../../bridge/validator-keys";
import { postBeacon, type RoutedEndpoint } from "../network/gatewayHttp";
import { RPC_READ_TIMEOUT_MS } from "../network/gatewayRpc";
import { refuse } from "./exitSubject";
import type { SignedVoluntaryExit } from "./voluntaryExit";

const EXIT_POOL_PATH = "/eth/v1/beacon/pool/voluntary_exits";

/**
 * Posts a signed exit to every server; the same exit twice does nothing.
 * @param endpoints - The local node and the gateways.
 * @param exit - The signed exit.
 * @throws {ValidatorKeyError} EXIT_REFUSED when no server took it.
 */
export async function broadcastExit(
  endpoints: readonly RoutedEndpoint[],
  exit: SignedVoluntaryExit,
): Promise<void> {
  const results = await Promise.allSettled(
    endpoints.map((endpoint) =>
      postBeacon(endpoint, EXIT_POOL_PATH, exit, RPC_READ_TIMEOUT_MS),
    ),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      console.warn("[validator:exit] Not taken:", String(result.reason));
    }
  }
  if (results.some(({ status }) => status === "fulfilled")) return;
  refuse(ValidatorKeyErrorCode.EXIT_REFUSED, "No server took the exit");
}
