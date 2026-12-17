import type { CrossCheckMismatch } from "../../bridge/types";
import {
  beaconCandidates,
  createHealthPool,
  executionCandidates,
  healthById,
  isFirstRoundDue,
} from "./endpointHealth";
import {
  beaconEndpoint,
  executionEndpoint,
  markFailed,
  pairWith,
  probeAll,
  publish,
  statusOf,
  type EndpointPair,
  type SelectorDeps,
  type SelectorState,
} from "./endpointSelection";
import { createStatusFeed } from "./endpointStatus";
import type { RoutedEndpoint } from "./gatewayHttp";
import { ProbeFailure } from "./gatewayProbe";

export {
  BACKOFF_INITIAL_MS,
  BACKOFF_MAX_MS,
  MAX_HEAD_LAG_BLOCKS,
} from "./endpointHealth";
export type { EndpointPair, SelectorDeps } from "./endpointSelection";
export { GatewayState, type GatewayStatus } from "../../bridge/types";

export type EndpointSelector = ReturnType<typeof createEndpointSelector>;

/**
 * Two gateways disagreed: the selected one is failed for execution and
 * beacon alike, and the mismatch is kept until dismissed (design 1.3).
 */
function reportMismatch(
  s: SelectorState,
  found: Omit<CrossCheckMismatch, "atMs">,
): CrossCheckMismatch {
  dropLocal(s, found.selectedId);
  const h = healthById(s.pool, found.selectedId);
  if (h !== undefined) {
    markFailed(s, h, {
      isOk: false,
      failure: ProbeFailure.UNHEALTHY,
      reason: "cross-check mismatch",
    });
    h.isBeaconOk = false;
    if (s.selectedBeacon === h) s.selectedBeacon = null;
  }
  const stamped = { ...found, atMs: s.deps.now() };
  s.mismatch = stamped;
  s.pool.suspects.add(found.selectedId);
  publish(s);
  return stamped;
}

/** A failed call or cross-check of the local node: the gateways take over. */
function dropLocal(s: SelectorState, id: string): void {
  if (s.local?.id === id) s.local = null;
}

/** A suspect local node stays out until the mismatch is dismissed. */
function setLocal(s: SelectorState, endpoint: RoutedEndpoint | null): void {
  s.local =
    endpoint !== null && s.pool.suspects.has(endpoint.id) ? null : endpoint;
}

function dismissMismatch(s: SelectorState): void {
  s.mismatch = null;
  s.pool.suspects.clear();
  publish(s);
}

function reportExecutionFailure(s: SelectorState, id: string): void {
  dropLocal(s, id);
  const h = healthById(s.pool, id);
  if (h === undefined) return;
  markFailed(s, h, {
    isOk: false,
    failure: ProbeFailure.NETWORK,
    reason: "a call failed",
  });
  publish(s);
}

function reportBeaconFailure(s: SelectorState, id: string): void {
  dropLocal(s, id);
  const h = healthById(s.pool, id);
  if (h === undefined) return;
  h.isBeaconOk = false;
  if (s.selectedBeacon === h) s.selectedBeacon = null;
}

/**
 * Owns "which gateway do we talk to" (design 1.2). Pure apart from the
 * injected probes and clock; the 60 s loop lives in gatewayService.ts.
 * @param deps - Endpoints, probes and clock.
 * @returns The selector.
 */
export function createEndpointSelector(deps: SelectorDeps) {
  const feed = createStatusFeed();
  const s: SelectorState = {
    deps,
    pool: createHealthPool(deps.endpoints),
    feed,
    selected: null,
    selectedBeacon: null,
    lastOkAtMs: null,
    connecting: null,
    round: null,
    mismatch: null,
    local: null,
  };
  return {
    probeAll: () => probeAll(s),
    /** Probes every endpoint now, ignoring backoff (the banner's Retry); joins a round in flight. */
    retry: () => probeAll(s, true),
    executionEndpoint: () => executionEndpoint(s),
    beaconEndpoint: () => beaconEndpoint(s),
    /** The execution endpoint and the next fastest usable one (design 1.3). */
    async executionPair(): Promise<EndpointPair | null> {
      return pairWith(await executionEndpoint(s), executionCandidates(s.pool));
    },
    /** The beacon endpoint and the next fastest chain-checked beacon one. */
    async beaconPair(): Promise<EndpointPair | null> {
      return pairWith(await beaconEndpoint(s), beaconCandidates(s.pool));
    },
    reportMismatch: (found: Omit<CrossCheckMismatch, "atMs">) =>
      reportMismatch(s, found),
    dismissMismatch: () => dismissMismatch(s),
    reportExecutionFailure: (id: string) => reportExecutionFailure(s, id),
    reportBeaconFailure: (id: string) => reportBeaconFailure(s, id),
    reportExecutionSuccess(id: string): void {
      if (healthById(s.pool, id) !== undefined) s.lastOkAtMs = deps.now();
    },
    /** The beacon pair of the two fastest gateways, never the local node. */
    async beaconGatewayPair(): Promise<EndpointPair | null> {
      if (isFirstRoundDue(s.pool)) await probeAll(s);
      const gateways = beaconCandidates(s.pool);
      return pairWith(gateways[0]?.endpoint ?? null, gateways);
    },
    /** The fastest chain-checked beacon gateway, ignoring the local node. */
    beaconGateway: (): RoutedEndpoint | null =>
      beaconCandidates(s.pool)[0]?.endpoint ?? null,
    /** The caught-up local node, or null when it fell behind or stopped (C2). */
    setLocalEndpoint: (endpoint: RoutedEndpoint | null) =>
      setLocal(s, endpoint),
    status: () => statusOf(s),
    onStatusChange: feed.onStatusChange,
  };
}
