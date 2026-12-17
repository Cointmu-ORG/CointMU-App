import { ServerRpcClient } from "./serverRpcClient";
import { parseServerUrls, ServerUrlsError } from "./serverUrls";

let client: ServerRpcClient | null = null;

function buildTimeUrls(): readonly string[] {
  try {
    return parseServerUrls(import.meta.env.MAIN_VITE_LEGACY_RPC_URLS);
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
