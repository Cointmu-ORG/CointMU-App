import { getNimbusPorts } from "../geth/process/ports";
import { callLocalGeth, localGethHttpUrl } from "../geth/rpc/localGeth";
import { safeParseHex } from "../geth/rpc/rpcUtils";
import type { EndpointSelector } from "../network/endpointSelector";
import { getBeaconData, type RoutedEndpoint } from "../network/gatewayHttp";
import { PROBE_TIMEOUT_MS } from "../network/gatewayProbe";
import { getGatewaySelector } from "../network/gatewayRpc";
import {
  checkLocalNode,
  LOCAL_ENDPOINT_ID,
  parseNodeSyncing,
  type LocalSyncInput,
} from "../network/localNodeSource";
import { fullNodeProgress } from "./fullNodeProgress";

/** One check per devnet slot is enough to follow the head. */
const LOCAL_NODE_POLL_MS = 12_000;
const LOCALHOST_ADDR = "127.0.0.1";
const SYNCING_ROUTE = "/eth/v1/node/syncing";
const PEER_COUNT_ROUTE = "/eth/v1/node/peer_count";
const DECIMAL = /^\d+$/;
const HEX = /^0x[0-9a-f]+$/i;

let timer: NodeJS.Timeout | null = null;

/** Our geth, over IPC so HTTP RPC may be off (#262), and Nimbus REST. */
function localEndpoint(): RoutedEndpoint {
  return {
    id: LOCAL_ENDPOINT_ID,
    rpcUrl: localGethHttpUrl(),
    beaconUrl: `http://${LOCALHOST_ADDR}:${getNimbusPorts().rest}`,
    fetch,
    callRpc: callLocalGeth,
  };
}

/** @throws When geth does not answer or answers an error. */
async function askGeth(method: string): Promise<unknown> {
  const envelope = await callLocalGeth(method, [], PROBE_TIMEOUT_MS);
  if ("error" in envelope) throw new Error(envelope.error.message);
  return envelope.result;
}

/** @throws When geth gives no hex count. */
async function gethPeerCount(): Promise<number> {
  const count = await askGeth("net_peerCount");
  if (typeof count === "string" && HEX.test(count)) return safeParseHex(count);
  throw new Error("malformed net_peerCount");
}

/** @throws When Nimbus gives no decimal count. */
async function nimbusPeerCount(local: RoutedEndpoint): Promise<number> {
  const data = await getBeaconData(local, PEER_COUNT_ROUTE, PROBE_TIMEOUT_MS);
  const { connected } = (data ?? {}) as { connected?: unknown };
  if (typeof connected === "string" && DECIMAL.test(connected)) {
    return Number(connected);
  }
  throw new Error(`malformed ${PEER_COUNT_ROUTE}`);
}

async function gatewayHeadSlot(
  selector: EndpointSelector | null,
): Promise<number | null> {
  const gateway = selector?.beaconGateway() ?? null;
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

/** The reads of one check, shared by the source choice and the progress. */
interface SyncReads {
  readonly geth: Promise<unknown>;
  readonly nimbus: Promise<unknown>;
  readonly gatewayHead: Promise<number | null>;
}

async function readSyncInput(reads: SyncReads): Promise<LocalSyncInput> {
  const [gethSyncing, nimbus, gatewayHead] = await Promise.all([
    reads.geth,
    reads.nimbus.then(parseNodeSyncing),
    reads.gatewayHead,
  ]);
  return {
    gethSyncing: gethSyncing !== false,
    nimbusSyncing: nimbus.isSyncing,
    localHeadSlot: nimbus.headSlot,
    gatewayHeadSlot: gatewayHead,
  };
}

/** @returns The value, or null when the read failed. */
const orNull = <T>(read: Promise<T>): Promise<T | null> =>
  read.catch(() => null);

/** The same answers for Settings (#260), each on its own, plus the peers. */
async function recordProgress(
  reads: SyncReads,
  local: RoutedEndpoint,
): Promise<void> {
  const [gethSyncing, nimbusSyncing, gatewayHead, gethPeers, nimbusPeers] =
    await Promise.all([
      orNull(reads.geth),
      orNull(reads.nimbus),
      reads.gatewayHead,
      orNull(gethPeerCount()),
      orNull(nimbusPeerCount(local)),
    ]);
  fullNodeProgress.sample({
    gethSyncing,
    gethPeers,
    nimbusSyncing,
    nimbusPeers,
    gatewayHeadSlot: gatewayHead,
  });
}

function tick(): void {
  // Null without servers: the sync is still recorded, for the watchdog too.
  const selector = getGatewaySelector();
  const local = localEndpoint();
  const reads: SyncReads = {
    geth: askGeth("eth_syncing"),
    nimbus: getBeaconData(local, SYNCING_ROUTE, PROBE_TIMEOUT_MS),
    gatewayHead: gatewayHeadSlot(selector),
  };
  // Not awaited by the check: a slow peer read must not delay it.
  recordProgress(reads, local).catch((err: unknown) => {
    console.warn("[local-node] Progress not recorded:", err);
  });
  void checkLocalNode({
    endpoint: local,
    readSyncInput: () => readSyncInput(reads),
    // A check still in flight after the stop must not bring the node back.
    setLocal: (endpoint) => {
      if (timer !== null) selector?.setLocalEndpoint(endpoint);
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
