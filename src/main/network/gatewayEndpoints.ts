import { isSpkiPin } from "../diagnostics/certificatePin";
import { NetworkConfigError } from "./networkConfigError";
import { EndpointKind, type GatewayEndpoint } from "./networkProfiles";

const HTTPS_PROTOCOL = "https:";
const KINDS: ReadonlySet<string> = new Set(Object.values(EndpointKind));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBareHttpsOrigin(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  try {
    const url = new URL(raw);
    // origin drops credentials, path, query and fragment, so any of them differs.
    return (
      url.protocol === HTTPS_PROTOCOL && url.origin === raw.replace(/\/$/, "")
    );
  } catch {
    // Not a URL; the caller reports it.
    return false;
  }
}

function parseEntry(name: string, entry: unknown): GatewayEndpoint {
  const fail = (what: string): never => {
    throw new NetworkConfigError(`${name}: ${what}`);
  };
  if (!isRecord(entry)) return fail("every entry must be an object");
  const { id, kind, rpcUrl, beaconUrl, pins } = entry;
  if (typeof id !== "string" || id === "") return fail("an entry has no id");
  if (typeof kind !== "string" || !KINDS.has(kind)) {
    return fail(`endpoint ${id} has an unknown kind`);
  }
  if (!isBareHttpsOrigin(rpcUrl)) {
    return fail(`endpoint ${id} rpcUrl must be a bare https origin`);
  }
  if (!isBareHttpsOrigin(beaconUrl)) {
    return fail(`endpoint ${id} beaconUrl must be a bare https origin`);
  }
  if (!Array.isArray(pins)) return fail(`endpoint ${id} pins must be a list`);
  if (!pins.every((pin) => typeof pin === "string" && isSpkiPin(pin))) {
    return fail(`endpoint ${id} has an invalid SPKI pin`);
  }
  if (kind === EndpointKind.INTERNAL && pins.length === 0) {
    return fail(`endpoint ${id} is internal and needs at least one SPKI pin`);
  }
  return {
    id,
    kind: kind as EndpointKind,
    rpcUrl: new URL(rpcUrl).origin,
    beaconUrl: new URL(beaconUrl).origin,
    pins: pins as string[],
  };
}

/**
 * Reads a profile's gateway list from a build-time variable: a JSON array of
 * { id, kind, rpcUrl, beaconUrl, pins }. The repository is public, so
 * internal addresses come from the release workflow, never from source.
 * @param name - The variable name, for error messages.
 * @param raw - Its value; empty or missing means no endpoints.
 * @returns The endpoints in the given order.
 * @throws {NetworkConfigError} When the value or any entry is invalid.
 */
export function parseGatewayEndpoints(
  name: string,
  raw: string | undefined,
): GatewayEndpoint[] {
  if (raw === undefined || raw.trim() === "") return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    throw new NetworkConfigError(`${name} is not valid JSON`);
  }
  if (!Array.isArray(list)) {
    throw new NetworkConfigError(`${name} must be a JSON array`);
  }
  const endpoints = list.map((entry) => parseEntry(name, entry));
  const seen = new Set<string>();
  for (const { id } of endpoints) {
    if (seen.has(id)) {
      throw new NetworkConfigError(`${name}: endpoint id ${id} appears twice`);
    }
    seen.add(id);
  }
  return endpoints;
}
