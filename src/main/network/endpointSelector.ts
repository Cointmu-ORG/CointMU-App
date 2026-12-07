import { GatewayState, type GatewayStatus } from "../../bridge/types";
import type { RoutedEndpoint } from "./gatewayHttp";
import {
  ProbeFailure,
  type BeaconProbe,
  type ExecutionProbe,
} from "./gatewayProbe";

/** Design 1.2: a head this far behind the best endpoint is still usable. */
export const MAX_HEAD_LAG_BLOCKS = 8;
export const BACKOFF_INITIAL_MS = 30_000;
export const BACKOFF_MAX_MS = 300_000;

export { GatewayState, type GatewayStatus } from "../../bridge/types";

export interface SelectorDeps {
  readonly endpoints: readonly RoutedEndpoint[];
  readonly probeExecution: (
    endpoint: RoutedEndpoint,
  ) => Promise<ExecutionProbe>;
  readonly probeBeacon: (endpoint: RoutedEndpoint) => Promise<BeaconProbe>;
  readonly now: () => number;
}

interface Health {
  readonly endpoint: RoutedEndpoint;
  execution: ExecutionProbe | null;
  isBeaconOk: boolean;
  /** The last chain check passed; beacon calls need it (design 1.2, step 5). */
  isChainOk: boolean;
  backoffMs: number;
  nextProbeAtMs: number;
}

export type EndpointSelector = ReturnType<typeof createEndpointSelector>;

/**
 * Owns "which gateway do we talk to" (design 1.2). Pure apart from the
 * injected probes and clock; the 60 s loop lives in gatewayService.ts.
 * @param deps - Endpoints, probes and clock.
 * @returns The selector.
 */
export function createEndpointSelector(deps: SelectorDeps) {
  const health = deps.endpoints.map<Health>((endpoint) => ({
    endpoint,
    execution: null,
    isBeaconOk: false,
    isChainOk: false,
    backoffMs: 0,
    nextProbeAtMs: 0,
  }));
  const listeners: ((status: GatewayStatus) => void)[] = [];
  let selected: Health | null = null;
  let selectedBeacon: Health | null = null;
  let lastOkAtMs: number | null = null;
  let lastStatus: GatewayStatus | null = null;
  let connecting: Promise<RoutedEndpoint | null> | null = null;
  let round: Promise<void> | null = null;

  const byId = (id: string) => health.find((h) => h.endpoint.id === id);
  const bestHead = () =>
    Math.max(...health.map((h) => (h.execution?.isOk ? h.execution.head : 0)));
  const isUsable = (h: Health) =>
    h.execution?.isOk === true &&
    h.execution.head >= bestHead() - MAX_HEAD_LAG_BLOCKS;
  const latency = (h: Health) =>
    h.execution?.isOk ? h.execution.latencyMs : Infinity;
  const candidates = () =>
    health.filter(isUsable).sort((a, b) => latency(a) - latency(b));

  function markFailed(h: Health, probe: ExecutionProbe): void {
    h.execution = probe;
    if (!probe.isOk && probe.failure === ProbeFailure.CHAIN)
      h.isChainOk = false;
    h.backoffMs =
      h.backoffMs === 0
        ? BACKOFF_INITIAL_MS
        : Math.min(h.backoffMs * 2, BACKOFF_MAX_MS);
    h.nextProbeAtMs = deps.now() + h.backoffMs;
    if (selected === h) selected = null;
    // Execution and beacon fail over separately; only a chain failure ends both.
    if (!h.isChainOk && selectedBeacon === h) selectedBeacon = null;
  }

  async function probeExecutionOf(h: Health): Promise<boolean> {
    const probe = await deps.probeExecution(h.endpoint);
    if (!probe.isOk) {
      markFailed(h, probe);
      return false;
    }
    h.execution = probe;
    h.isChainOk = true;
    h.backoffMs = 0;
    h.nextProbeAtMs = 0;
    lastOkAtMs = deps.now();
    return true;
  }

  async function probeOne(h: Health): Promise<void> {
    if (!(await probeExecutionOf(h))) return;
    h.isBeaconOk = (await deps.probeBeacon(h.endpoint)).isOk;
    if (!h.isBeaconOk && selectedBeacon === h) selectedBeacon = null;
  }

  function status(): GatewayStatus {
    const hasCandidate = selected !== null || candidates().length > 0;
    const endpointId = selected?.endpoint.id ?? null;
    if (hasCandidate)
      return { state: GatewayState.CONNECTED, endpointId, lastOkAtMs };
    const failures = health.map((h) =>
      h.execution?.isOk === false ? h.execution.failure : null,
    );
    let state: GatewayState = GatewayState.CONNECTING;
    if (failures.includes(ProbeFailure.CHAIN)) state = GatewayState.WRONG_CHAIN;
    else if (lastOkAtMs !== null || failures.includes(ProbeFailure.UNHEALTHY))
      state = GatewayState.LOST;
    else if (failures.every((f) => f === ProbeFailure.NETWORK))
      state = GatewayState.UNREACHABLE;
    return { state, endpointId, lastOkAtMs };
  }

  function publish(): void {
    const next = status();
    const isChanged =
      lastStatus === null ||
      next.state !== lastStatus.state ||
      next.endpointId !== lastStatus.endpointId;
    lastStatus = next;
    if (isChanged) listeners.forEach((listener) => listener(next));
  }

  /** One round at a time: a call that overlaps a round waits for it. */
  function probeAll(isForced = false): Promise<void> {
    round ??= runRound(isForced).finally(() => {
      round = null;
    });
    return round;
  }

  // Before the first round ends no endpoint has a probe result yet.
  const isFirstRoundDue = () => health.every((h) => h.execution === null);

  async function runRound(isForced: boolean): Promise<void> {
    const due = health.filter((h) => isForced || h.nextProbeAtMs <= deps.now());
    await Promise.all(due.map(probeOne));
    if (selected !== null && !isUsable(selected)) selected = null;
    // Each candidate was just probed, so selecting one needs no extra check.
    if (selected === null) selected = candidates()[0] ?? null;
    publish();
  }

  async function connect(): Promise<RoutedEndpoint | null> {
    for (const h of candidates()) {
      // Chain ID check on every connect (design 1.2, step 2).
      if ((await probeExecutionOf(h)) && isUsable(h)) {
        selected = h;
        break;
      }
    }
    publish();
    return selected?.endpoint ?? null;
  }

  return {
    probeAll: () => probeAll(),
    /** Probes every endpoint now, ignoring backoff (the banner's Retry); joins a round in flight. */
    retry: () => probeAll(true),
    async executionEndpoint(): Promise<RoutedEndpoint | null> {
      if (isFirstRoundDue()) await probeAll();
      if (selected !== null) return selected.endpoint;
      connecting ??= connect().finally(() => {
        connecting = null;
      });
      return connecting;
    },
    async beaconEndpoint(): Promise<RoutedEndpoint | null> {
      if (isFirstRoundDue()) await probeAll();
      if (selectedBeacon?.isChainOk && selectedBeacon.isBeaconOk)
        return selectedBeacon.endpoint;
      const next = health
        .filter((h) => h.isBeaconOk && h.isChainOk)
        .sort((a, b) => latency(a) - latency(b))[0];
      selectedBeacon = next ?? null;
      return selectedBeacon?.endpoint ?? null;
    },
    reportExecutionFailure(id: string): void {
      const h = byId(id);
      if (h === undefined) return;
      markFailed(h, {
        isOk: false,
        failure: ProbeFailure.NETWORK,
        reason: "a call failed",
      });
      publish();
    },
    reportBeaconFailure(id: string): void {
      const h = byId(id);
      if (h === undefined) return;
      h.isBeaconOk = false;
      if (selectedBeacon === h) selectedBeacon = null;
    },
    reportExecutionSuccess(id: string): void {
      if (byId(id) !== undefined) lastOkAtMs = deps.now();
    },
    status,
    onStatusChange(listener: (status: GatewayStatus) => void): () => void {
      listeners.push(listener);
      return () => listeners.splice(listeners.indexOf(listener), 1);
    },
  };
}
