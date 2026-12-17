/**
 * The only methods 1.11 sends to the CointMU servers. Everything else,
 * sends and signing included, is refused before any request leaves the app.
 */
const SERVER_READ_METHODS: ReadonlySet<string> = new Set([
  "eth_blockNumber",
  "eth_chainId",
  "eth_gasPrice",
  "eth_syncing",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_getBalance",
  "eth_getTransactionCount",
  "eth_getTransactionByHash",
  "eth_getTransactionReceipt",
  "eth_getCode",
  "eth_call",
  "eth_getLogs",
  "net_version",
  "net_peerCount",
  "web3_clientVersion",
]);

/** True when the method only reads chain state. */
export function isServerReadMethod(method: string): boolean {
  return SERVER_READ_METHODS.has(method);
}
