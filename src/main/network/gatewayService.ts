import type { DevnetConfig } from "./devnetConfig";
import {
  createEndpointSelector,
  type EndpointSelector,
} from "./endpointSelector";
import { runFinalizedCrossCheck } from "./finalizedCrossCheck";
import type { RoutedEndpoint } from "./gatewayHttp";
import { getGatewaySelector, setGatewaySelector } from "./gatewayRpc";
import {
  probeBeacon,
  probeExecution,
  ProbeFailure,
  type BeaconProbe,
  type ExecutionProbe,
} from "./gatewayProbe";
import { makeGatewayFetch } from "./gatewaySession";
import type { ChainParams, NetworkProfile } from "./networkProfiles";

/** Design 1.2, step 4. */
export const PROBE_INTERVAL_MS = 60_000;
/** The id of #180's env endpoint in a dev run. */
export const DEV_RUN_ENDPOINT_ID = "dev-run";

/**
 * The endpoints a gateway session talks to. A dev run keeps #180's env
 * endpoint (http allowed, P2); a QA build uses the profile's gateways
 * through the pinned session.
 * @param profile - This run's profile.
 * @param devnetEndpoint - The dev run's env endpoint, or null.
 * @returns The endpoints, each with the fetch that reaches it.
 */
export function routedEndpoints(
  profile: NetworkProfile,
  devnetEndpoint: DevnetConfig | null,
): RoutedEndpoint[] {
  if (devnetEndpoint !== null) {
    return [
      {
        id: DEV_RUN_ENDPOINT_ID,
        rpcUrl: devnetEndpoint.rpcUrl,
        beaconUrl: devnetEndpoint.beaconUrl,
        fetch: (input, init) => fetch(input, init),
      },
    ];
  }
  const pinnedFetch = makeGatewayFetch(profile.endpoints);
  return profile.endpoints.map(({ id, rpcUrl, beaconUrl }) => ({
    id,
    rpcUrl,
    beaconUrl,
    fetch: pinnedFetch,
  }));
}

export interface GatewayServiceDeps {
  readonly endpoints: readonly RoutedEndpoint[];
  readonly chainId: number;
  readonly chainParams: ChainParams | null;
  /** Telemetry for a gateway that answered for another chain. */
  readonly reportChainFailure: (endpointId: string) => void;
}

export interface GatewayService {
  readonly selector: EndpointSelector;
  /** Settles once the first probe round has, whatever it found. */
  readonly firstRound: Promise<void>;
  readonly stop: () => void;
}

function reportingChainFailures<P extends ExecutionProbe | BeaconProbe>(
  probe: (endpoint: RoutedEndpoint) => Promise<P>,
  report: (endpointId: string) => void,
): (endpoint: RoutedEndpoint) => Promise<P> {
  return async (endpoint) => {
    const result = await probe(endpoint);
    if (!result.isOk && result.failure === ProbeFailure.CHAIN) {
      report(endpoint.id);
    }
    return result;
  };
}

/**
 * Starts the session's endpoint selector: a probe round now, then every
 * PROBE_INTERVAL_MS (endpoints in backoff wait their turn). Gateway calls
 * (rpcUtils, the beacon client) use this selector until stop().
 * @param deps - Endpoints, the profile's chain, and the telemetry hook.
 * @returns The selector and a stop function.
 */
export function startGatewayService(deps: GatewayServiceDeps): GatewayService {
  const selector = createEndpointSelector({
    endpoints: deps.endpoints,
    probeExecution: reportingChainFailures(
      (endpoint) => probeExecution(endpoint, deps.chainId),
      deps.reportChainFailure,
    ),
    probeBeacon: reportingChainFailures(
      (endpoint) => probeBeacon(endpoint, deps.chainId, deps.chainParams),
      deps.reportChainFailure,
    ),
    now: Date.now,
  });
  const runRound = (): Promise<void> => {
    const probed = selector.probeAll().catch((err: unknown) => {
      console.error("[gateway] Probe round failed:", err);
    });
    // Design 1.3: after each round, not before firstRound settles.
    void probed
      .then(() => runFinalizedCrossCheck(selector))
      .catch((err: unknown) => {
        console.error("[gateway] Finalized cross-check failed:", err);
      });
    return probed;
  };
  const firstRound = runRound();
  const timer = setInterval(() => void runRound(), PROBE_INTERVAL_MS);
  timer.unref?.();
  setGatewaySelector(selector);
  return {
    selector,
    firstRound,
    stop: () => {
      clearInterval(timer);
      if (getGatewaySelector() === selector) setGatewaySelector(null);
    },
  };
}
