import type { BeaconChainSpec } from "../../bridge/beacon";
import { BeaconError } from "./beaconErrors";

/**
 * Answers of a gateway whose proxy does not pass the validator list (#194):
 * shown as "--", not as an error. 5xx and transport failures are real errors.
 */
const REFUSED_STATUSES: ReadonlySet<number> = new Set([400, 403, 404, 405]);

export interface ActiveValidatorCounterDeps {
  readonly client: {
    readonly chainSpec: () => Promise<BeaconChainSpec>;
    readonly activeValidatorCount: () => Promise<number>;
  };
  readonly now: () => number;
  /** Told once per session that a gateway refuses the list. */
  readonly warn: (message: string) => void;
}

interface CachedCount {
  readonly value: number | null;
  readonly untilMs: number;
}

const isRefused = (err: unknown): err is BeaconError =>
  err instanceof BeaconError &&
  err.httpStatus !== null &&
  REFUSED_STATUSES.has(err.httpStatus);

/**
 * The network's active validator count for the dashboard (#194, D2). The
 * list is read at most once per epoch length and never leaves main;
 * callers that ask while a read runs share it.
 * @param deps - The beacon client, the clock and the warning sink.
 * @returns A function giving the count, or null while a gateway refuses
 *   the path (cached for the epoch too, so it is not asked again).
 * @throws {BeaconError} From the returned function, on any other failure;
 *   failures are not cached.
 */
export function createActiveValidatorCounter(
  deps: ActiveValidatorCounterDeps,
): () => Promise<number | null> {
  let epochMs: number | null = null;
  let cached: CachedCount | null = null;
  let inFlight: Promise<number | null> | null = null;
  let hasWarned = false;

  const read = async (): Promise<number | null> => {
    if (epochMs === null) {
      const spec = await deps.client.chainSpec();
      epochMs = spec.slotDurationMs * spec.slotsPerEpoch;
    }
    const startedAtMs = deps.now();
    let value: number | null;
    try {
      value = await deps.client.activeValidatorCount();
    } catch (err) {
      if (!isRefused(err)) throw err;
      if (!hasWarned) {
        hasWarned = true;
        deps.warn(
          `[beacon] Active validator count unavailable: ${err.message}`,
        );
      }
      value = null;
    }
    cached = { value, untilMs: startedAtMs + epochMs };
    return value;
  };

  return () => {
    if (cached !== null && deps.now() < cached.untilMs) {
      return Promise.resolve(cached.value);
    }
    inFlight ??= read().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
}
