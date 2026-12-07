import {
  resolveDevnetConfig,
  type DevnetConfig,
  type DevnetEnv,
} from "./devnetConfig";
import { parseGatewayEndpoints } from "./gatewayEndpoints";
import { NetworkConfigError } from "./networkConfigError";
import { DEVNET, MAINNET, type NetworkProfile } from "./networkProfiles";

const FLAG_ON = "1";

/** Build-time variables (electron-vite inlines MAIN_VITE_*). */
export interface NetworkEnv extends DevnetEnv {
  /** "1" only in internal QA builds: the build runs the devnet (N3). */
  readonly MAIN_VITE_QA_DEVNET?: string;
  /** JSON gateway list of the mainnet profile, see gatewayEndpoints.ts. */
  readonly MAIN_VITE_MAINNET_GATEWAYS?: string;
  /** JSON gateway list of the devnet profile. */
  readonly MAIN_VITE_DEVNET_GATEWAYS?: string;
}

export interface ActiveNetwork {
  readonly profile: NetworkProfile;
  /** #180's env endpoints of an unpackaged devnet run, else null. */
  readonly devnetEndpoint: DevnetConfig | null;
}

/**
 * Picks this run's network profile. A packaged build runs mainnet unless it
 * was built as a QA build; an unpackaged run may also use #180's devnet env.
 * Nothing at runtime can add a URL or switch the profile.
 * @param isPackaged - app.isPackaged; true ignores the dev-run variables.
 * @param env - The build-time environment.
 * @returns The profile with its gateways, and the dev-run endpoint if any.
 * @throws {NetworkConfigError} When a gateway list or the dev-run endpoints
 *   are invalid, or a QA build has no gateway it can reach yet.
 */
export function resolveActiveNetwork(
  isPackaged: boolean,
  env: NetworkEnv,
): ActiveNetwork {
  const devnetEndpoint = resolveDevnetConfig(isPackaged, env);
  const isDevnet =
    devnetEndpoint !== null || env.MAIN_VITE_QA_DEVNET === FLAG_ON;
  if (!isDevnet) {
    const endpoints = parseGatewayEndpoints(
      "MAIN_VITE_MAINNET_GATEWAYS",
      env.MAIN_VITE_MAINNET_GATEWAYS,
    );
    return { profile: { ...MAINNET, endpoints }, devnetEndpoint };
  }
  const endpoints = parseGatewayEndpoints(
    "MAIN_VITE_DEVNET_GATEWAYS",
    env.MAIN_VITE_DEVNET_GATEWAYS,
  );
  // shortcut: gateway calls need the pinned EndpointSelector (phase 2); until
  // then only a dev run's env endpoints can carry a devnet session.
  if (devnetEndpoint === null) {
    throw new NetworkConfigError(
      "This QA build runs the devnet, but this version cannot reach devnet gateways yet",
    );
  }
  return { profile: { ...DEVNET, endpoints }, devnetEndpoint };
}

let activeProfile: NetworkProfile = { ...MAINNET, endpoints: [] };

/**
 * Records this run's profile; bootstrap calls it once.
 * @param profile - The resolved profile.
 */
export function setActiveProfile(profile: NetworkProfile): void {
  activeProfile = profile;
}

/** @returns This run's profile; mainnet without gateways until bootstrap sets it. */
export function getActiveProfile(): NetworkProfile {
  return activeProfile;
}
