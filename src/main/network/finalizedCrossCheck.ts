import { toQuantity } from "ethers";
import { CrossCheckKind, type CrossCheckMismatch } from "../../bridge/types";
import type { EndpointPair, EndpointSelector } from "./endpointSelector";
import {
  getBeaconData,
  GatewayUnreachableError,
  postJsonRpc,
  type RoutedEndpoint,
} from "./gatewayHttp";
import { PROBE_TIMEOUT_MS } from "./gatewayProbe";

/** A mismatch before the selector stamps its time. */
export type FoundMismatch = Omit<CrossCheckMismatch, "atMs">;

/** A pair that has a second gateway to compare with. */
export interface CheckedPair {
  readonly primary: RoutedEndpoint;
  readonly secondary: RoutedEndpoint;
}

interface BlockRef {
  readonly number: number;
  readonly hash: string;
}

export interface Checkpoint {
  readonly epoch: string;
  readonly root: string;
}

const HEX_QUANTITY = /^0x[0-9a-f]+$/i;
const HASH_32 = /^0x[0-9a-f]{64}$/i;
const HEX_RADIX = 16;
const FINALIZED_TAG = "finalized";
const FINALITY_ROUTE = "/eth/v1/beacon/states/head/finality_checkpoints";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A gateway that does not answer is no mismatch: the check is skipped. */
async function skipUnreachable<T>(
  run: () => Promise<T | null>,
): Promise<T | null> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof GatewayUnreachableError) return null;
    throw err;
  }
}

export function mismatchOf(
  kind: CrossCheckKind,
  pair: CheckedPair,
  selectedValue: string,
  otherValue: string,
): FoundMismatch {
  return {
    kind,
    selectedId: pair.primary.id,
    otherId: pair.secondary.id,
    selectedValue,
    otherValue,
  };
}

async function readBlock(
  endpoint: RoutedEndpoint,
  tag: string,
): Promise<BlockRef | null> {
  const reply = await postJsonRpc(
    endpoint,
    "eth_getBlockByNumber",
    [tag, false],
    PROBE_TIMEOUT_MS,
  );
  if (!("result" in reply) || !isRecord(reply.result)) return null;
  const { number, hash } = reply.result;
  if (typeof number !== "string" || !HEX_QUANTITY.test(number)) return null;
  if (typeof hash !== "string" || !HASH_32.test(hash)) return null;
  return { number: parseInt(number, HEX_RADIX), hash: hash.toLowerCase() };
}

async function hashAt(
  endpoint: RoutedEndpoint,
  finalized: BlockRef,
  number: number,
): Promise<string | null> {
  if (finalized.number === number) return finalized.hash;
  return (await readBlock(endpoint, toQuantity(number)))?.hash ?? null;
}

/**
 * Compares the finalized execution block of two gateways (design 1.3). One
 * may have finalized a newer block, so both hashes are taken at the lower
 * of the two block numbers.
 * @param pair - The selected gateway and the one it is compared with.
 * @returns The mismatch, or null when they agree or one did not answer.
 */
export function compareFinalizedBlocks(
  pair: CheckedPair,
): Promise<FoundMismatch | null> {
  return skipUnreachable(async () => {
    const [mine, theirs] = await Promise.all([
      readBlock(pair.primary, FINALIZED_TAG),
      readBlock(pair.secondary, FINALIZED_TAG),
    ]);
    if (mine === null || theirs === null) return null;
    const common = Math.min(mine.number, theirs.number);
    const [selectedValue, otherValue] = await Promise.all([
      hashAt(pair.primary, mine, common),
      hashAt(pair.secondary, theirs, common),
    ]);
    if (selectedValue === null || otherValue === null) return null;
    if (selectedValue === otherValue) return null;
    return mismatchOf(
      CrossCheckKind.FINALIZED_BLOCK,
      pair,
      selectedValue,
      otherValue,
    );
  });
}

/**
 * @param endpoint - A beacon gateway.
 * @returns Its finalized checkpoint (root in lower case), or null when the
 *   answer has no epoch or root.
 * @throws {GatewayUnreachableError} When the gateway does not answer.
 */
export async function readCheckpoint(
  endpoint: RoutedEndpoint,
): Promise<Checkpoint | null> {
  const data = await getBeaconData(endpoint, FINALITY_ROUTE, PROBE_TIMEOUT_MS);
  if (!isRecord(data) || !isRecord(data.finalized)) return null;
  const { epoch, root } = data.finalized;
  if (typeof epoch !== "string" || typeof root !== "string") return null;
  return { epoch, root: root.toLowerCase() };
}

/**
 * Compares the beacon finalized checkpoint of two gateways (design 1.3).
 * Checkpoints of different epochs are not compared: one gateway has only
 * finalized later.
 * @param pair - The selected beacon gateway and the one it is compared with.
 * @returns The mismatch, or null when they agree, differ in epoch, or one
 *   did not answer.
 */
export function compareFinalityCheckpoints(
  pair: CheckedPair,
): Promise<FoundMismatch | null> {
  return skipUnreachable(async () => {
    const [mine, theirs] = await Promise.all([
      readCheckpoint(pair.primary),
      readCheckpoint(pair.secondary),
    ]);
    if (mine === null || theirs === null || mine.epoch !== theirs.epoch)
      return null;
    if (mine.root === theirs.root) return null;
    return mismatchOf(
      CrossCheckKind.FINALITY_CHECKPOINT,
      pair,
      `${mine.epoch}:${mine.root}`,
      `${theirs.epoch}:${theirs.root}`,
    );
  });
}

/**
 * @param pair - A selector pair, or null.
 * @returns The pair when it has a second gateway, else null.
 */
export function checkedPair(pair: EndpointPair | null): CheckedPair | null {
  if (pair === null || pair.secondary === null) return null;
  return { primary: pair.primary, secondary: pair.secondary };
}

/**
 * The finalized check of one probe round: execution first, then beacon
 * unless execution already found a mismatch (which fails both).
 * @param selector - The session's selector.
 */
export async function runFinalizedCrossCheck(
  selector: Pick<
    EndpointSelector,
    "executionPair" | "beaconPair" | "reportMismatch"
  >,
): Promise<void> {
  const execution = checkedPair(await selector.executionPair());
  const found =
    (execution === null ? null : await compareFinalizedBlocks(execution)) ??
    (await compareBeacon(selector));
  if (found !== null) selector.reportMismatch(found);
}

async function compareBeacon(
  selector: Pick<EndpointSelector, "beaconPair">,
): Promise<FoundMismatch | null> {
  const beacon = checkedPair(await selector.beaconPair());
  return beacon === null ? null : compareFinalityCheckpoints(beacon);
}
