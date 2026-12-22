/**
 * What the chain must say before a deposit (design 3.2): the profile's
 * deposit contract, and no validator of this key (check 7). Two gateways
 * must agree, or the caught-up local node says so.
 */
import type { EndpointPair } from "../network/endpointSelector";
import {
  getBeaconData,
  GatewayUnreachableError,
  type RoutedEndpoint,
} from "../network/gatewayHttp";
import {
  DEPOSIT_CONTRACT_PATH,
  isDepositContract,
} from "../network/gatewayProbe";
import { RPC_READ_TIMEOUT_MS } from "../network/gatewayRpc";
import { LOCAL_ENDPOINT_ID } from "../network/localNodeSource";
import {
  ValidatorKeyError,
  ValidatorKeyErrorCode,
} from "../validatorKeys/validatorKeyError";

const VALIDATORS_PATH = "/eth/v1/beacon/states/head/validators";
/** Since Electra a deposit waits here before its key is a validator. */
const PENDING_DEPOSITS_PATH = "/eth/v1/beacon/states/head/pending_deposits";

export interface DepositSubject {
  readonly pubkey: string;
  readonly chainId: number;
  readonly contract: string;
}

function refuse(code: ValidatorKeyErrorCode, message: string): never {
  throw new ValidatorKeyError(code, message);
}

function sourcesOf(pair: EndpointPair | null): readonly RoutedEndpoint[] {
  if (pair?.primary.id === LOCAL_ENDPOINT_ID) return [pair.primary];
  if (pair === null || pair.secondary === null) {
    return refuse(
      ValidatorKeyErrorCode.DEPOSIT_UNCHECKED,
      "Fewer than two gateways can check the deposit",
    );
  }
  return [pair.primary, pair.secondary];
}

function listOf(source: RoutedEndpoint, data: unknown): readonly unknown[] {
  if (Array.isArray(data)) return data;
  return refuse(
    ValidatorKeyErrorCode.DEPOSIT_UNCHECKED,
    `${source.id} answered no list`,
  );
}

function pendingPubkey(source: RoutedEndpoint, entry: unknown): string {
  const { pubkey } = (entry ?? {}) as { readonly pubkey?: unknown };
  if (typeof pubkey === "string") return pubkey.toLowerCase();
  return refuse(
    ValidatorKeyErrorCode.DEPOSIT_UNCHECKED,
    `${source.id} answered a pending deposit without a key`,
  );
}

async function checkSource(
  source: RoutedEndpoint,
  subject: DepositSubject,
): Promise<void> {
  const read = (path: string): Promise<unknown> =>
    getBeaconData(source, path, RPC_READ_TIMEOUT_MS);
  const [contract, validators, pending] = await Promise.all([
    read(DEPOSIT_CONTRACT_PATH),
    read(`${VALIDATORS_PATH}?id=${subject.pubkey}`),
    read(PENDING_DEPOSITS_PATH),
  ]);
  if (!isDepositContract(contract, subject.chainId, subject.contract)) {
    refuse(
      ValidatorKeyErrorCode.DEPOSIT_CONTRACT_MISMATCH,
      `${source.id} names another deposit contract`,
    );
  }
  const isPending = listOf(source, pending)
    .map((entry) => pendingPubkey(source, entry))
    .includes(subject.pubkey.toLowerCase());
  if (isPending || listOf(source, validators).length > 0) {
    refuse(
      ValidatorKeyErrorCode.ALREADY_ON_CHAIN,
      `${source.id} already knows this validator key`,
    );
  }
}

/**
 * @param pair - The selector's beacon pair.
 * @param subject - The key, and the profile's chain ID and contract.
 * @throws ValidatorKeyError DEPOSIT_UNCHECKED without two gateways or a local
 *   node that answer, DEPOSIT_CONTRACT_MISMATCH, or ALREADY_ON_CHAIN.
 */
export async function checkDepositOnChain(
  pair: EndpointPair | null,
  subject: DepositSubject,
): Promise<void> {
  try {
    await Promise.all(
      sourcesOf(pair).map((source) => checkSource(source, subject)),
    );
  } catch (err) {
    if (!(err instanceof GatewayUnreachableError)) throw err;
    refuse(ValidatorKeyErrorCode.DEPOSIT_UNCHECKED, err.message);
  }
}
