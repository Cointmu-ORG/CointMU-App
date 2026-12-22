import { checkChainId } from "./chainIdCheck";
import {
  getBeaconData,
  GatewayUnreachableError,
  postJsonRpc,
  type RoutedEndpoint,
} from "./gatewayHttp";
import type { ChainParams } from "./networkProfiles";

/** Per call of a health probe (design 1.2). */
export const PROBE_TIMEOUT_MS = 3_000;

const HEX_QUANTITY = /^0x[0-9a-f]+$/i;
const HEX_RADIX = 16;
const DECIMAL_RADIX = 10;

export const DEPOSIT_CONTRACT_PATH = "/eth/v1/config/deposit_contract";

export const ProbeFailure = {
  /** No answer: timeout, refused, unreachable, DNS, TLS pin. */
  NETWORK: "network",
  /** It answered for another chain, genesis or deposit contract. */
  CHAIN: "chain",
  /** Right chain, but syncing, optimistic or erroring. */
  UNHEALTHY: "unhealthy",
  /** Nothing pinned to compare against: fails closed. */
  UNVERIFIED: "unverified",
} as const;

export type ProbeFailure = (typeof ProbeFailure)[keyof typeof ProbeFailure];

interface ProbeFailed {
  readonly isOk: false;
  readonly failure: ProbeFailure;
  readonly reason: string;
}

export type ExecutionProbe =
  | { readonly isOk: true; readonly head: number; readonly latencyMs: number }
  | ProbeFailed;

export type BeaconProbe = { readonly isOk: true } | ProbeFailed;

const failed = (failure: ProbeFailure, reason: string): ProbeFailed => ({
  isOk: false,
  failure,
  reason,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function withNetworkFailure<T>(
  run: () => Promise<T | ProbeFailed>,
): Promise<T | ProbeFailed> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof GatewayUnreachableError) {
      return failed(ProbeFailure.NETWORK, err.message);
    }
    throw err;
  }
}

/**
 * Execution health (design 1.2): eth_chainId equals the profile's, then
 * eth_syncing is false and eth_blockNumber gives the head. The lag against
 * other gateways is the selector's rule.
 * @param endpoint - The gateway to probe.
 * @param chainId - The profile's chain ID.
 * @returns The head and the chain ID round trip, or why it failed.
 */
export function probeExecution(
  endpoint: RoutedEndpoint,
  chainId: number,
): Promise<ExecutionProbe> {
  return withNetworkFailure(async () => {
    const started = performance.now();
    const chainReply = await postJsonRpc(
      endpoint,
      "eth_chainId",
      [],
      PROBE_TIMEOUT_MS,
    );
    const latencyMs = performance.now() - started;
    const chain = await checkChainId(
      () => Promise.resolve(chainReply),
      chainId,
    );
    if (!chain.isOk) {
      const failure =
        "error" in chainReply ? ProbeFailure.UNHEALTHY : ProbeFailure.CHAIN;
      return failed(failure, chain.reason);
    }
    const syncing = await postJsonRpc(
      endpoint,
      "eth_syncing",
      [],
      PROBE_TIMEOUT_MS,
    );
    if (!("result" in syncing) || syncing.result !== false) {
      return failed(ProbeFailure.UNHEALTHY, "the node is syncing");
    }
    const block = await postJsonRpc(
      endpoint,
      "eth_blockNumber",
      [],
      PROBE_TIMEOUT_MS,
    );
    if (
      !("result" in block) ||
      typeof block.result !== "string" ||
      !HEX_QUANTITY.test(block.result)
    ) {
      return failed(
        ProbeFailure.UNHEALTHY,
        "eth_blockNumber gave no block number",
      );
    }
    return { isOk: true, head: parseInt(block.result, HEX_RADIX), latencyMs };
  });
}

/**
 * Beacon health (design 1.2): genesis validators root and deposit contract
 * equal the profile's, and the node is neither syncing nor optimistic.
 * Without pinned chain params nothing can match, so it fails closed.
 * @param endpoint - The gateway to probe.
 * @param chainId - The profile's chain ID.
 * @param params - The profile's chain params, null while placeholders.
 * @returns isOk, or why it failed.
 */
export function probeBeacon(
  endpoint: RoutedEndpoint,
  chainId: number,
  params: ChainParams | null,
): Promise<BeaconProbe> {
  if (params === null) {
    return Promise.resolve(
      failed(
        ProbeFailure.UNVERIFIED,
        "the profile has no pinned chain params yet",
      ),
    );
  }
  return withNetworkFailure(async () => {
    const genesis = await getBeaconData(
      endpoint,
      "/eth/v1/beacon/genesis",
      PROBE_TIMEOUT_MS,
    );
    if (
      !isRecord(genesis) ||
      genesis.genesis_validators_root !== params.genesisValidatorsRoot
    ) {
      return failed(ProbeFailure.CHAIN, "another genesis validators root");
    }
    const syncing = await getBeaconData(
      endpoint,
      "/eth/v1/node/syncing",
      PROBE_TIMEOUT_MS,
    );
    if (
      !isRecord(syncing) ||
      syncing.is_syncing !== false ||
      syncing.is_optimistic !== false
    ) {
      return failed(
        ProbeFailure.UNHEALTHY,
        "the beacon node is syncing or optimistic",
      );
    }
    const deposit = await getBeaconData(
      endpoint,
      DEPOSIT_CONTRACT_PATH,
      PROBE_TIMEOUT_MS,
    );
    if (!isDepositContract(deposit, chainId, params.depositContract.address))
      return failed(ProbeFailure.CHAIN, "another deposit contract");
    return { isOk: true };
  });
}

/**
 * @param data - The `data` of DEPOSIT_CONTRACT_PATH.
 * @param chainId - The profile's chain ID.
 * @param address - The profile's deposit contract.
 * @returns Whether the node names the same contract on the same chain.
 */
export function isDepositContract(
  data: unknown,
  chainId: number,
  address: string,
): boolean {
  return (
    isRecord(data) &&
    typeof data.chain_id === "string" &&
    parseInt(data.chain_id, DECIMAL_RADIX) === chainId &&
    typeof data.address === "string" &&
    data.address.toLowerCase() === address.toLowerCase()
  );
}
