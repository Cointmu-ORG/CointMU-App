import { ServerRpcClient } from "./serverRpcClient";
import { parseServerUrls, ServerUrlsError } from "./serverUrls";

let client: ServerRpcClient | null = null;

function buildTimeUrls(): readonly string[] {
  try {
    const urls = parseServerUrls(import.meta.env.MAIN_VITE_LEGACY_RPC_URLS);
    if (urls.length === 0) {
      console.warn(
        "[server-rpc] This build has no servers to read from: set MAIN_VITE_LEGACY_RPC_URLS in .env (see .env.example) and build again",
      );
    }
    return urls;
  } catch (err) {
    if (!(err instanceof ServerUrlsError)) throw err;
    // A bad build value must not crash the wallet: it shows "unreachable".
    console.error("[server-rpc] Ignoring the server list:", err.message);
    return [];
  }
}

/** The app-wide client over the servers this build was made for. */
export function getServerRpc(): ServerRpcClient {
  client ??= new ServerRpcClient(buildTimeUrls());
  return client;
}

/**
 * True while no server answers. The client logs that change once, so polling
 * readers use this to stay quiet instead of logging every failed poll.
 */
export function isServerOutage(): boolean {
  return getServerRpc().reachability() === "unreachable";
}
