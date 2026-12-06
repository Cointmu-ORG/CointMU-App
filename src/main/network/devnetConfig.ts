import { NetworkConfigError } from "./networkConfigError";

/**
 * Dev-only devnet mode: an unpackaged app (npm run dev) started with
 * MAIN_VITE_DEVNET=1 talks to the PoS devnet (Cointmu-ORG/CointMU-Node
 * devnet/) instead of spawning its bundled geth. A packaged app ignores every
 * one of these variables, even one baked in at build time. The chain ID and
 * userData suffix come from the devnet profile (networkProfiles.ts).
 */

const DEVNET_FLAG_ON = "1";
const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);

export interface DevnetConfig {
  /** Execution JSON-RPC endpoint, from MAIN_VITE_DEVNET_RPC. */
  readonly rpcUrl: string;
  /** Beacon REST API origin, from MAIN_VITE_DEVNET_BEACON. */
  readonly beaconUrl: string;
}

/** The devnet variables read here; electron-vite inlines them. */
export interface DevnetEnv {
  readonly MAIN_VITE_DEVNET?: string;
  readonly MAIN_VITE_DEVNET_RPC?: string;
  readonly MAIN_VITE_DEVNET_BEACON?: string;
}

/**
 * @param name - The variable name, for the error message.
 * @param raw - Its value.
 * @returns The URL as given, without a trailing slash.
 * @throws {NetworkConfigError} When it is missing, not http(s), carries
 *   credentials, a path, a query or a fragment.
 */
function parseEndpoint(name: string, raw: string | undefined): string {
  if (!raw) throw new NetworkConfigError(`${name} is not set`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new NetworkConfigError(`${name} is not a URL`);
  }
  const hasExtras =
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "";
  if (!ALLOWED_PROTOCOLS.has(url.protocol) || hasExtras) {
    throw new NetworkConfigError(`${name} must be a bare http(s) origin`);
  }
  return url.origin;
}

/**
 * Decides whether this run is a devnet session. Pure, so tests can prove the
 * packaged case.
 * @param isPackaged - app.isPackaged; true ignores the devnet variables.
 * @param env - The build-time environment (import.meta.env).
 * @returns The endpoints, or null for a normal session.
 * @throws {NetworkConfigError} When devnet mode is on in a dev run but an
 *   endpoint is unusable; there is no default endpoint.
 */
export function resolveDevnetConfig(
  isPackaged: boolean,
  env: DevnetEnv,
): DevnetConfig | null {
  if (isPackaged || env.MAIN_VITE_DEVNET !== DEVNET_FLAG_ON) return null;
  return {
    rpcUrl: parseEndpoint("MAIN_VITE_DEVNET_RPC", env.MAIN_VITE_DEVNET_RPC),
    beaconUrl: parseEndpoint(
      "MAIN_VITE_DEVNET_BEACON",
      env.MAIN_VITE_DEVNET_BEACON,
    ),
  };
}

let activeDevnet: DevnetConfig | null = null;

/**
 * Records the session's devnet endpoints; bootstrap calls it once.
 * @param config - The resolved config, or null for a normal session.
 */
export function setDevnetConfig(config: DevnetConfig | null): void {
  activeDevnet = config;
}

/** @returns The devnet endpoints, or null outside devnet mode. */
export function getDevnetConfig(): DevnetConfig | null {
  return activeDevnet;
}
