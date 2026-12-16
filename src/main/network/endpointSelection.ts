import type { CrossCheckMismatch, GatewayStatus } from "../../bridge/types";
import {
  beaconCandidates,
  executionCandidates,
  isFirstRoundDue,
  isUsable,
  recordFailure,
  recordSuccess,
  type Health,
  type HealthPool,
} from "./endpointHealth";
import { gatewayStatusOf, type StatusFeed } from "./endpointStatus";
import type { RoutedEndpoint } from "./gatewayHttp";
import type { BeaconProbe, ExecutionProbe } from "./gatewayProbe";

export interface SelectorDeps {
  readonly endpoints: readonly RoutedEndpoint[];
  readonly probeExecution: (
    endpoint: RoutedEndpoint,
  ) => Promise<ExecutionProbe>;
  readonly probeBeacon: (endpoint: RoutedEndpoint) => Promise<BeaconProbe>;
  readonly now: () => number;
}

/** The selected endpoint and the one a cross-check compares it with. */
export interface EndpointPair {
  readonly primary: RoutedEndpoint;
  /** Null when no second healthy endpoint exists. */
  readonly secondary: RoutedEndpoint | null;
}

/** One selector's state; only this module and endpointSelector.ts change it. */
export interface SelectorState {
  readonly deps: SelectorDeps;
  readonly pool: HealthPool;
  readonly feed: StatusFeed;
  selected: Health | null;
  selectedBeacon: Health | null;
  lastOkAtMs: number | null;
  connecting: Promise<RoutedEndpoint | null> | null;
  round: Promise<void> | null;
  mismatch: CrossCheckMismatch | null;
  /** The caught-up local node (full mode, C2): preferred over every gateway. */
  local: RoutedEndpoint | null;
}

export function markFailed(
  s: SelectorState,
  h: Health,
  probe: ExecutionProbe,
): void {
  recordFailure(h, probe, s.deps.now());
  if (s.selected === h) s.selected = null;
  // Execution and beacon fail over separately; only a chain failure ends both.
  if (!h.isChainOk && s.selectedBeacon === h) s.selectedBeacon = null;
}

async function probeExecutionOf(s: SelectorState, h: Health): Promise<boolean> {
  const probe = await s.deps.probeExecution(h.endpoint);
  if (!probe.isOk) {
    markFailed(s, h, probe);
    return false;
  }
  recordSuccess(h, probe);
  s.lastOkAtMs = s.deps.now();
  return true;
}

async function probeOne(s: SelectorState, h: Health): Promise<void> {
  if (!(await probeExecutionOf(s, h))) return;
  h.isBeaconOk = (await s.deps.probeBeacon(h.endpoint)).isOk;
  if (!h.isBeaconOk && s.selectedBeacon === h) s.selectedBeacon = null;
}

export function statusOf(s: SelectorState): GatewayStatus {
  return gatewayStatusOf({
    health: s.pool.health,
    selected: s.selected,
    hasCandidate: s.selected !== null || executionCandidates(s.pool).length > 0,
    lastOkAtMs: s.lastOkAtMs,
    mismatch: s.mismatch,
  });
}

export const publish = (s: SelectorState) => s.feed.publish(statusOf(s));

/** One round at a time: a call that overlaps a round waits for it. */
export function probeAll(s: SelectorState, isForced = false): Promise<void> {
  s.round ??= runRound(s, isForced).finally(() => {
    s.round = null;
  });
  return s.round;
}

async function runRound(s: SelectorState, isForced: boolean): Promise<void> {
  const due = s.pool.health.filter(
    (h) => isForced || h.nextProbeAtMs <= s.deps.now(),
  );
  await Promise.all(due.map((h) => probeOne(s, h)));
  if (s.selected !== null && !isUsable(s.pool, s.selected)) s.selected = null;
  // Each candidate was just probed, so selecting one needs no extra check.
  if (s.selected === null) s.selected = executionCandidates(s.pool)[0] ?? null;
  publish(s);
}

async function connect(s: SelectorState): Promise<RoutedEndpoint | null> {
  for (const h of executionCandidates(s.pool)) {
    // Chain ID check on every connect (design 1.2, step 2).
    if ((await probeExecutionOf(s, h)) && isUsable(s.pool, h)) {
      s.selected = h;
      break;
    }
  }
  publish(s);
  return s.selected?.endpoint ?? null;
}

export async function executionEndpoint(
  s: SelectorState,
): Promise<RoutedEndpoint | null> {
  if (s.local !== null) return s.local;
  if (isFirstRoundDue(s.pool)) await probeAll(s);
  if (s.selected !== null) return s.selected.endpoint;
  s.connecting ??= connect(s).finally(() => {
    s.connecting = null;
  });
  return s.connecting;
}

export async function beaconEndpoint(
  s: SelectorState,
): Promise<RoutedEndpoint | null> {
  if (s.local !== null) return s.local;
  if (isFirstRoundDue(s.pool)) await probeAll(s);
  if (s.selectedBeacon?.isChainOk && s.selectedBeacon.isBeaconOk)
    return s.selectedBeacon.endpoint;
  s.selectedBeacon = beaconCandidates(s.pool)[0] ?? null;
  return s.selectedBeacon?.endpoint ?? null;
}

export function pairWith(
  primary: RoutedEndpoint | null,
  pool: readonly Health[],
): EndpointPair | null {
  if (primary === null) return null;
  const other = pool.find((h) => h.endpoint !== primary && h.isChainOk);
  return { primary, secondary: other?.endpoint ?? null };
}
