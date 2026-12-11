import { toQuantity } from "ethers";
import {
  AccountCheckOutcome,
  CrossCheckKind,
  type AccountCrossCheck,
} from "../../bridge/types";
import type { EndpointSelector } from "./endpointSelector";
import {
  checkedPair,
  mismatchOf,
  type CheckedPair,
  type FoundMismatch,
} from "./finalizedCrossCheck";
import {
  GatewayUnreachableError,
  postJsonRpc,
  type RoutedEndpoint,
} from "./gatewayHttp";
// A slow but healthy gateway is no failure here: give it a normal read's time.
import { RPC_READ_TIMEOUT_MS } from "./gatewayRpc";

export type AccountSelector = Pick<
  EndpointSelector,
  "executionPair" | "reportMismatch" | "reportExecutionFailure"
>;

interface AccountState {
  /** The block the values were read at; a fork shows as another hash. */
  readonly blockHash: string;
  readonly nonce: bigint;
  readonly balance: bigint;
}

const HEX_QUANTITY = /^0x[0-9a-f]+$/i;
const UNCHECKED: AccountCrossCheck = {
  outcome: AccountCheckOutcome.UNCHECKED,
};

async function readQuantity(
  endpoint: RoutedEndpoint,
  method: string,
  params: readonly unknown[],
): Promise<bigint | null> {
  const reply = await postJsonRpc(
    endpoint,
    method,
    params,
    RPC_READ_TIMEOUT_MS,
  );
  if (!("result" in reply) || typeof reply.result !== "string") return null;
  return HEX_QUANTITY.test(reply.result) ? BigInt(reply.result) : null;
}

/** One gateway's read; a gateway that does not answer is reported and gives null. */
async function readFrom<T>(
  selector: AccountSelector,
  endpoint: RoutedEndpoint,
  read: (endpoint: RoutedEndpoint) => Promise<T | null>,
): Promise<T | null> {
  try {
    return await read(endpoint);
  } catch (err) {
    if (!(err instanceof GatewayUnreachableError)) throw err;
    selector.reportExecutionFailure(endpoint.id);
    return null;
  }
}

async function readAccount(
  endpoint: RoutedEndpoint,
  address: string,
  block: string,
): Promise<AccountState | null> {
  const [blockHash, nonce, balance] = await Promise.all([
    readBlockHash(endpoint, block),
    readQuantity(endpoint, "eth_getTransactionCount", [address, block]),
    readQuantity(endpoint, "eth_getBalance", [address, block]),
  ]);
  if (blockHash === null || nonce === null || balance === null) return null;
  return { blockHash, nonce, balance };
}

async function readBlockHash(
  endpoint: RoutedEndpoint,
  block: string,
): Promise<string | null> {
  const reply = await postJsonRpc(
    endpoint,
    "eth_getBlockByNumber",
    [block, false],
    RPC_READ_TIMEOUT_MS,
  );
  if (!("result" in reply)) return null;
  const { result } = reply;
  if (typeof result !== "object" || result === null) return null;
  if (!("hash" in result) || typeof result.hash !== "string") return null;
  return result.hash.toLowerCase();
}

function compare(
  pair: CheckedPair,
  mine: AccountState,
  theirs: AccountState,
): FoundMismatch | null {
  if (mine.nonce !== theirs.nonce) {
    const values = [mine.nonce.toString(), theirs.nonce.toString()] as const;
    return mismatchOf(CrossCheckKind.NONCE, pair, ...values);
  }
  if (mine.balance !== theirs.balance) {
    const values = [
      mine.balance.toString(),
      theirs.balance.toString(),
    ] as const;
    return mismatchOf(CrossCheckKind.BALANCE, pair, ...values);
  }
  return null;
}

/**
 * Before a send (design 1.3): nonce and balance of the sender on the
 * selected gateway and a second healthy one, both read at the lower of the
 * two heads. A mismatch fails the selected gateway and is returned.
 * @param selector - The session's selector.
 * @param address - The sender, already validated.
 * @returns agree, mismatch, or unchecked when no second gateway answered.
 */
export async function crossCheckAccount(
  selector: AccountSelector,
  address: string,
): Promise<AccountCrossCheck> {
  const pair = checkedPair(await selector.executionPair());
  if (pair === null) return UNCHECKED;
  const ends = [pair.primary, pair.secondary] as const;
  const heads = await Promise.all(
    ends.map((end) =>
      readFrom(selector, end, (e) => readQuantity(e, "eth_blockNumber", [])),
    ),
  );
  if (heads[0] === null || heads[1] === null) return UNCHECKED;
  const block = toQuantity(heads[0] < heads[1] ? heads[0] : heads[1]);
  const [mine, theirs] = await Promise.all(
    ends.map((end) =>
      readFrom(selector, end, (e) => readAccount(e, address, block)),
    ),
  );
  if (mine === null || theirs === null) return UNCHECKED;
  // Not finalized yet: different blocks at this height are a fork, not a lie.
  if (mine.blockHash !== theirs.blockHash) return UNCHECKED;
  const found = compare(pair, mine, theirs);
  if (found === null) return { outcome: AccountCheckOutcome.AGREE };
  return {
    outcome: AccountCheckOutcome.MISMATCH,
    mismatch: selector.reportMismatch(found),
  };
}
