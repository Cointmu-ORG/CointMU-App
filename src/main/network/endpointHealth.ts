import type { RoutedEndpoint } from "./gatewayHttp";
import { ProbeFailure, type ExecutionProbe } from "./gatewayProbe";

/** Design 1.2: a head this far behind the best endpoint is still usable. */
export const MAX_HEAD_LAG_BLOCKS = 8;
export const BACKOFF_INITIAL_MS = 30_000;
export const BACKOFF_MAX_MS = 300_000;

/** What the last probes and calls say about one endpoint. */
export interface Health {
  readonly endpoint: RoutedEndpoint;
  execution: ExecutionProbe | null;
  isBeaconOk: boolean;
  /** The last chain check passed; beacon calls need it (design 1.2, step 5). */
  isChainOk: boolean;
  backoffMs: number;
  nextProbeAtMs: number;
}

/** Every endpoint's health, and the ones a cross-check took out of use. */
export interface HealthPool {
  readonly health: readonly Health[];
  // Endpoints a cross-check failed; out of use until the user dismisses it.
  readonly suspects: Set<string>;
}

/**
 * A pool with no probe results yet.
 * @param endpoints - The profile's gateways.
 * @returns The pool.
 */
export function createHealthPool(
  endpoints: readonly RoutedEndpoint[],
): HealthPool {
  const health = endpoints.map<Health>((endpoint) => ({
    endpoint,
    execution: null,
    isBeaconOk: false,
    isChainOk: false,
    backoffMs: 0,
    nextProbeAtMs: 0,
  }));
  return { health, suspects: new Set<string>() };
}

export const healthById = (pool: HealthPool, id: string) =>
  pool.health.find((h) => h.endpoint.id === id);

/** The highest head any endpoint's last probe reported. */
export const bestHead = (health: readonly Health[]) =>
  Math.max(...health.map((h) => (h.execution?.isOk ? h.execution.head : 0)));

export const isUsable = (pool: HealthPool, h: Health) =>
  !pool.suspects.has(h.endpoint.id) &&
  h.execution?.isOk === true &&
  h.execution.head >= bestHead(pool.health) - MAX_HEAD_LAG_BLOCKS;

const latency = (h: Health) =>
  h.execution?.isOk ? h.execution.latencyMs : Infinity;

/** Usable execution endpoints, fastest first. */
export const executionCandidates = (pool: HealthPool) =>
  pool.health
    .filter((h) => isUsable(pool, h))
    .sort((a, b) => latency(a) - latency(b));

/** Chain-checked endpoints whose beacon probe passed, fastest first. */
export const beaconCandidates = (pool: HealthPool) =>
  pool.health
    .filter(
      (h) => h.isBeaconOk && h.isChainOk && !pool.suspects.has(h.endpoint.id),
    )
    .sort((a, b) => latency(a) - latency(b));

// Before the first round ends no endpoint has a probe result yet.
export const isFirstRoundDue = (pool: HealthPool) =>
  pool.health.every((h) => h.execution === null);

/**
 * Records a failed probe or call and doubles the backoff, up to the maximum.
 * @param h - The endpoint that failed.
 * @param probe - The failure.
 * @param nowMs - The current time.
 */
export function recordFailure(
  h: Health,
  probe: ExecutionProbe,
  nowMs: number,
): void {
  h.execution = probe;
  if (!probe.isOk && probe.failure === ProbeFailure.CHAIN) h.isChainOk = false;
  h.backoffMs =
    h.backoffMs === 0
      ? BACKOFF_INITIAL_MS
      : Math.min(h.backoffMs * 2, BACKOFF_MAX_MS);
  h.nextProbeAtMs = nowMs + h.backoffMs;
}

/**
 * Records a passed probe: the chain check passed and the backoff is over.
 * @param h - The endpoint probed.
 * @param probe - The passed probe.
 */
export function recordSuccess(h: Health, probe: ExecutionProbe): void {
  h.execution = probe;
  h.isChainOk = true;
  h.backoffMs = 0;
  h.nextProbeAtMs = 0;
}
