// Test-only: an in-memory CointMU gateway behind a fetch function. It serves
// the JSON-RPC methods and beacon routes the selector and probes use.

export const DEVNET_ROOT =
  "0x1111111111111111111111111111111111111111111111111111111111111111";
export const DEPOSIT_ADDRESS = "0x00000000219ab540356cBB839Cbe05303d7705Fa";

export interface FakeGatewayState {
  chainId: number;
  isSyncing: boolean;
  head: number;
  finalizedHash: string;
  genesisValidatorsRoot: string;
  isBeaconSyncing: boolean;
  isOptimistic: boolean;
  depositChainId: number;
  depositAddress: string;
  /** true: every request fails like an unreachable host. */
  isDown: boolean;
  /** These JSON-RPC methods fail like an unreachable host; the rest answer. */
  readonly unreachableMethods: string[];
  /** Every JSON-RPC method this gateway was asked, in order. */
  readonly rpcCalls: string[];
  /** Raw transactions it received through eth_sendRawTransaction. */
  readonly rawTransactions: string[];
}

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });

function rpcResult(state: FakeGatewayState, method: string, params: unknown[]) {
  switch (method) {
    case "eth_chainId":
      return `0x${state.chainId.toString(16)}`;
    case "eth_syncing":
      return state.isSyncing ? { currentBlock: "0x1" } : false;
    case "eth_blockNumber":
      return `0x${state.head.toString(16)}`;
    case "eth_getBlockByNumber":
      return {
        hash: state.finalizedHash,
        number: `0x${state.head.toString(16)}`,
      };
    case "eth_sendRawTransaction":
      state.rawTransactions.push(String(params[0]));
      return `0x${"ab".repeat(32)}`;
    default:
      return null;
  }
}

function beaconData(state: FakeGatewayState, path: string): unknown {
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
    ...overrides,
  };
  const fakeFetch: typeof fetch = async (input, init) => {
    if (state.isDown) throw new TypeError("fetch failed: ECONNREFUSED");
    const url = new URL(String(input));
    if (init?.method === "POST") {
      const { id, method, params } = JSON.parse(String(init.body)) as {
        id: number;
        method: string;
        params: unknown[];
      };
      state.rpcCalls.push(method);
      if (state.unreachableMethods.includes(method)) {
        throw new TypeError("fetch failed: ECONNRESET");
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
