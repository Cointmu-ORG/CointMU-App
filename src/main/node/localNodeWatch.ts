import { getNimbusPorts, getRpcPort } from "../geth/process/ports";
import { nodeHttpUrl } from "../geth/rpc/rpcUtils";
import type { EndpointSelector } from "../network/endpointSelector";
import {
  getBeaconData,
  postJsonRpc,
  type RoutedEndpoint,
} from "../network/gatewayHttp";
import { PROBE_TIMEOUT_MS } from "../network/gatewayProbe";
import { getGatewaySelector } from "../network/gatewayRpc";
import {
  checkLocalNode,
  parseNodeSyncing,
  type LocalSyncInput,
} from "../network/localNodeSource";

/** One check per devnet slot is enough to follow the head. */
const LOCAL_NODE_POLL_MS = 12_000;
const LOCAL_ENDPOINT_ID = "local";
const LOCALHOST_ADDR = "127.0.0.1";
const SYNCING_ROUTE = "/eth/v1/node/syncing";

let timer: NodeJS.Timeout | null = null;

/** Our geth HTTP RPC and Nimbus REST, both loopback only. */
function localEndpoint(): RoutedEndpoint {
  return {
    id: LOCAL_ENDPOINT_ID,
    rpcUrl: nodeHttpUrl(getRpcPort()),
    beaconUrl: `http://${LOCALHOST_ADDR}:${getNimbusPorts().rest}`,
    fetch,
  };
}

async function isGethSyncing(local: RoutedEndpoint): Promise<boolean> {
  const envelope = await postJsonRpc(
    local,
    "eth_syncing",
    [],
    PROBE_TIMEOUT_MS,
  );
  if ("error" in envelope) throw new Error(envelope.error.message);
  return envelope.result !== false;
}

async function gatewayHeadSlot(
  selector: EndpointSelector,
): Promise<number | null> {
  const gateway = selector.beaconGateway();
  if (gateway === null) return null;
  try {
    const data = await getBeaconData(gateway, SYNCING_ROUTE, PROBE_TIMEOUT_MS);
    return parseNodeSyncing(data).headSlot;
  } catch (err) {
    console.warn(
      "[local-node] Gateway head unreadable:",
      (err as Error).message,
    );
    return null;
  }
}

async function readSyncInput(
  selector: EndpointSelector,
  local: RoutedEndpoint,
): Promise<LocalSyncInput> {
  const [gethSyncing, nimbus, gatewayHead] = await Promise.all([
    isGethSyncing(local),
    getBeaconData(local, SYNCING_ROUTE, PROBE_TIMEOUT_MS).then(
      parseNodeSyncing,
    ),
    gatewayHeadSlot(selector),
  ]);
  return {
    gethSyncing,
    nimbusSyncing: nimbus.isSyncing,
    localHeadSlot: nimbus.headSlot,
    gatewayHeadSlot: gatewayHead,
  };
}

function tick(): void {
  const selector = getGatewaySelector();
  if (selector === null) return;
  const local = localEndpoint();
  void checkLocalNode({
    endpoint: local,
    readSyncInput: () => readSyncInput(selector, local),
    // A check still in flight after the stop must not bring the node back.
    setLocal: (endpoint) => {
      if (timer !== null) selector.setLocalEndpoint(endpoint);
    },
  });
}

/** Full mode is ready: check now, then every LOCAL_NODE_POLL_MS (C2). */
export function startLocalNodeWatch(): void {
  if (timer !== null) return;
  tick();
  timer = setInterval(tick, LOCAL_NODE_POLL_MS);
  timer.unref();
}

/** Leaving full mode: reads go back to the gateways at once. */
export function stopLocalNodeWatch(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
  getGatewaySelector()?.setLocalEndpoint(null);
}
