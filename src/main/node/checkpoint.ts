import { access } from "node:fs/promises";
import { join } from "node:path";
import {
  type CheckedPair,
  type Checkpoint,
  readCheckpoint,
} from "../network/finalizedCrossCheck";
import {
  GatewayUnreachableError,
  getBeaconData,
  type RoutedEndpoint,
} from "../network/gatewayHttp";
import { PROBE_TIMEOUT_MS } from "../network/gatewayProbe";

/**
 * Nimbus's database under its data dir (conf.nim databaseDir = "db",
 * beacon_chain_db.nim name "nbc"), as the 10a CI run left it.
 */
export const NIMBUS_DB_FILE = join("db", "nbc.sqlite3");

const EPOCH = /^\d+$/;
const ROOT_32 = /^0x[0-9a-f]{64}$/;
/** The first read plus one more when the two gateways are a few seconds apart. */
const MAX_READS = 2;

export type CheckpointResult =
  | {
      readonly kind: "agreed";
      readonly epoch: number;
      readonly blockRoot: string;
      /** The gateway the checkpoint proxy forwards to. */
      readonly gateway: RoutedEndpoint;
    }
  | { readonly kind: "too-few-gateways" }
  | { readonly kind: "mismatch" }
  /** Neither gateway serves the light-client bootstrap of the agreed root. */
  | { readonly kind: "no-bootstrap" };

/** Minor 9: a gateway one epoch behind usually catches up within a slot. */
export interface SlotWait {
  readonly sleep: (ms: number) => Promise<void>;
  /** The profile's slot duration. */
  readonly slotMs: number;
}

const BOOTSTRAP_ROUTE = "/eth/v1/beacon/light_client/bootstrap/";

/** An unreachable gateway or a malformed answer both count as no answer. */
async function readValid(endpoint: RoutedEndpoint): Promise<Checkpoint | null> {
  let checkpoint: Checkpoint | null;
  try {
    checkpoint = await readCheckpoint(endpoint);
  } catch (err) {
    if (err instanceof GatewayUnreachableError) return null;
    throw err;
  }
  if (checkpoint === null) return null;
  if (!EPOCH.test(checkpoint.epoch) || !ROOT_32.test(checkpoint.root)) {
    return null;
  }
  return checkpoint;
}

async function servesBootstrap(
  endpoint: RoutedEndpoint,
  root: string,
): Promise<boolean> {
  try {
    await getBeaconData(
      endpoint,
      `${BOOTSTRAP_ROUTE}${root}`,
      PROBE_TIMEOUT_MS,
    );
    return true;
  } catch (err) {
    if (err instanceof GatewayUnreachableError) return false;
    throw err;
  }
}

/**
 * Nimbus v26.11.2 initializes from genesis, not from the checkpoint, when
 * the light-client bootstrap of the trusted root is missing (a Lighthouse
 * without that sync committee answers 404), so the proxy must forward to a
 * gateway that serves it.
 * @returns The first gateway of the pair that serves it, or null.
 */
async function bootstrapGateway(
  pair: CheckedPair,
  root: string,
): Promise<RoutedEndpoint | null> {
  for (const endpoint of [pair.primary, pair.secondary]) {
    if (await servesBootstrap(endpoint, root)) return endpoint;
  }
  console.warn(
    "[full:checkpoint] Neither %s nor %s serves the light-client bootstrap",
    pair.primary.id,
    pair.secondary.id,
  );
  return null;
}

/**
 * The finalized checkpoint two gateways agree on, for Nimbus's
 * `--trusted-block-root` (R14, R15). Different epochs usually mean one
 * gateway finalized a moment later, so the pair is read once more after one
 * slot (minor 9); still
 * different, it is a mismatch.
 * @param pair - The selector's beacon pair, or null with fewer than two.
 * @param wait - The sleep before the re-read and the profile's slot length.
 * @returns The agreed checkpoint, too-few-gateways, or mismatch.
 */
export async function readAgreedCheckpoint(
  pair: CheckedPair | null,
  wait: SlotWait,
): Promise<CheckpointResult> {
  if (pair === null) return { kind: "too-few-gateways" };
  for (let read = 1; read <= MAX_READS; read++) {
    if (read > 1) await wait.sleep(wait.slotMs);
    const [mine, theirs] = await Promise.all([
      readValid(pair.primary),
      readValid(pair.secondary),
    ]);
    if (mine === null || theirs === null) return { kind: "too-few-gateways" };
    if (mine.epoch !== theirs.epoch) continue;
    if (mine.root !== theirs.root) return { kind: "mismatch" };
    const gateway = await bootstrapGateway(pair, mine.root);
    if (gateway === null) return { kind: "no-bootstrap" };
    return {
      kind: "agreed",
      epoch: Number(mine.epoch),
      blockRoot: mine.root,
      gateway,
    };
  }
  return { kind: "mismatch" };
}

/**
 * R13: only an empty database needs a checkpoint.
 * @param dataDir - Nimbus's `--data-dir`.
 * @returns True when Nimbus has no database there yet.
 */
export async function isNimbusDbEmpty(dataDir: string): Promise<boolean> {
  try {
    await access(join(dataDir, NIMBUS_DB_FILE));
    return false;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw err;
  }
}
