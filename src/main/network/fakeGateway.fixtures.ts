// Test-only: an in-memory CointMU gateway behind a fetch function. It serves
// the JSON-RPC methods and beacon routes the selector and probes use.

import { Transaction } from "ethers";

export const DEVNET_ROOT =
  "0x1111111111111111111111111111111111111111111111111111111111111111";
export const DEPOSIT_ADDRESS = "0x00000000219ab540356cBB839Cbe05303d7705Fa";

export interface FakeGatewayState {
  chainId: number;
  isSyncing: boolean;
  head: number;
  finalizedNumber: number;
  finalizedHash: string;
  /** Block hashes by number; a number not listed answers finalizedHash. */
  blockHashes: Record<number, string>;
  finalizedCheckpoint: { epoch: string; root: string };
  /** false: light_client/bootstrap of the finalized root answers 404, as a Lighthouse without its sync committee data does. */
  hasLightClientBootstrap: boolean;
  /** Per lower-case address; absent means 0. */
  nonces: Record<string, number>;
  /** Wei as a hex quantity, per lower-case address; absent means 0x0. */
  balances: Record<string, string>;
  /** eth_sendRawTransaction answers this JSON-RPC error when set. */
  rawTxError: { code: number; message: string } | null;
  /** Hashes eth_getTransactionByHash finds. */
  knownTxHashes: string[];
  genesisValidatorsRoot: string;
  isBeaconSyncing: boolean;
  isOptimistic: boolean;
  depositChainId: number;
  depositAddress: string;
  /** true: every request fails like an unreachable host. */
  isDown: boolean;
  /** true: requests hang until their abort signal fires. */
  isHanging: boolean;
  /** These JSON-RPC methods fail like an unreachable host; the rest answer. */
  readonly unreachableMethods: string[];
  /** Every JSON-RPC method this gateway was asked, in order. */
  readonly rpcCalls: string[];
  /** The params of each call in rpcCalls, in the same order. */
  readonly rpcParams: unknown[][];
  /** Raw transactions it received through eth_sendRawTransaction. */
  readonly rawTransactions: string[];
}

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });

function hangUntilAborted(signal: AbortSignal | null | undefined) {
  return new Promise<Response>((_resolve, reject) => {
    signal?.addEventListener("abort", () =>
      reject(new TypeError("fetch failed: aborted")),
    );
  });
}

const hex = (value: number): string => `0x${value.toString(16)}`;
const addressOf = (params: unknown[]): string =>
  String(params[0]).toLowerCase();

function blockByNumber(state: FakeGatewayState, tag: unknown) {
  if (tag === "finalized") {
    return { hash: state.finalizedHash, number: hex(state.finalizedNumber) };
  }
  if (typeof tag === "string" && tag.startsWith("0x")) {
    const number = parseInt(tag, 16);
    return {
      hash: state.blockHashes[number] ?? state.finalizedHash,
      number: tag,
    };
  }
  return { hash: state.finalizedHash, number: hex(state.head) };
}

function rpcResult(state: FakeGatewayState, method: string, params: unknown[]) {
  switch (method) {
    case "eth_chainId":
      return hex(state.chainId);
    case "eth_syncing":
      return state.isSyncing ? { currentBlock: "0x1" } : false;
    case "eth_blockNumber":
      return hex(state.head);
    case "eth_getBlockByNumber":
      return blockByNumber(state, params[0]);
    case "eth_getTransactionCount":
      return hex(state.nonces[addressOf(params)] ?? 0);
    case "eth_getBalance":
      return state.balances[addressOf(params)] ?? "0x0";
    case "eth_getTransactionByHash":
      return state.knownTxHashes.includes(String(params[0]))
        ? { hash: params[0] }
        : null;
    case "eth_sendRawTransaction":
      state.rawTransactions.push(String(params[0]));
      return Transaction.from(String(params[0])).hash;
    default:
      return null;
  }
}

const BOOTSTRAP_PATH = "/eth/v1/beacon/light_client/bootstrap/";

function beaconData(state: FakeGatewayState, path: string): unknown {
  if (path.startsWith(BOOTSTRAP_PATH)) {
    const isServed =
      state.hasLightClientBootstrap &&
      path === `${BOOTSTRAP_PATH}${state.finalizedCheckpoint.root}`;
    return isServed ? { header: { beacon: { slot: "384" } } } : undefined;
  }
  switch (path) {
    case "/eth/v1/beacon/genesis":
      return {
        genesis_time: "1700000000",
        genesis_validators_root: state.genesisValidatorsRoot,
        genesis_fork_version: "0x10000000",
      };
    case "/eth/v1/node/syncing":
      return {
        head_slot: "100",
        sync_distance: "0",
        is_syncing: state.isBeaconSyncing,
        is_optimistic: state.isOptimistic,
        el_offline: false,
      };
    case "/eth/v1/beacon/states/head/finality_checkpoints":
      return { finalized: state.finalizedCheckpoint };
    case "/eth/v1/config/spec":
      return { SECONDS_PER_SLOT: "6" };
    case "/eth/v1/config/deposit_contract":
      return {
        chain_id: String(state.depositChainId),
        address: state.depositAddress,
      };
    default:
      return undefined;
  }
}

/**
 * @param overrides - Fields that differ from a healthy devnet gateway.
 * @returns The gateway state (mutable, so tests can change it) and its fetch.
 */
export function createFakeGateway(overrides: Partial<FakeGatewayState> = {}): {
  readonly state: FakeGatewayState;
  readonly fetch: typeof fetch;
} {
  const state: FakeGatewayState = {
    chainId: 19129,
    isSyncing: false,
    head: 1000,
    finalizedHash: `0x${"0f".repeat(32)}`,
    genesisValidatorsRoot: DEVNET_ROOT,
    isBeaconSyncing: false,
    isOptimistic: false,
    depositChainId: 19129,
    depositAddress: DEPOSIT_ADDRESS,
    isDown: false,
    unreachableMethods: [],
    rpcCalls: [],
    rawTransactions: [],
    isHanging: false,
    finalizedNumber: 990,
    blockHashes: {},
    finalizedCheckpoint: { epoch: "12", root: `0x${"aa".repeat(32)}` },
    hasLightClientBootstrap: true,
    nonces: {},
    balances: {},
    rawTxError: null,
    knownTxHashes: [],
    rpcParams: [],
    ...overrides,
  };
  const fakeFetch: typeof fetch = async (input, init) => {
    if (state.isDown) throw new TypeError("fetch failed: ECONNREFUSED");
    if (state.isHanging) return hangUntilAborted(init?.signal);
    const url = new URL(String(input));
    if (init?.method === "POST") {
      const { id, method, params } = JSON.parse(String(init.body)) as {
        id: number;
        method: string;
        params: unknown[];
      };
      state.rpcCalls.push(method);
      state.rpcParams.push(params);
      if (state.unreachableMethods.includes(method)) {
        throw new TypeError("fetch failed: ECONNRESET");
      }
      if (method === "eth_sendRawTransaction" && state.rawTxError !== null) {
        return json({ jsonrpc: "2.0", id, error: state.rawTxError });
      }
      return json({
        jsonrpc: "2.0",
        id,
        result: rpcResult(state, method, params),
      });
    }
    const data = beaconData(state, url.pathname);
    if (data === undefined) return new Response("not found", { status: 404 });
    return json({ data });
  };
  return { state, fetch: fakeFetch };
}
