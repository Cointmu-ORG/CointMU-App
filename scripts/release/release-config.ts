/**
 * What a 2.0 release build must contain before anything is built: the real
 * mainnet chain config and, for every CointMU server, a gateway, a beacon
 * boot node and a geth boot node. Messages never hold an address, a pin or a
 * node key: the release log is public.
 */
import { decodeBase64, decodeRlp, hexlify, toUtf8String } from "ethers";
import {
  parseBootnodeList,
  parseEnode,
} from "../../src/main/geth/bootnode/bootnode";
import { parseGatewayEndpoints } from "../../src/main/network/gatewayEndpoints";
import type { NetworkProfile } from "../../src/main/network/networkProfiles";
import { nimbusBootstrapEnrs } from "../../src/main/nimbus/nimbusBootnodes";

/** Nimbus passes 32 empty slots only when 3 beacon peers confirm them (#258). */
export const MIN_SERVERS = 3;
const ENR_PREFIX = "enr:";
/** An ENR is [signature, seq, key, value, key, value, …] (EIP-778). */
const ENR_FIRST_KEY_INDEX = 2;
const IPV4_BYTES = 4;

export interface ReleaseConfig {
  readonly profile: Pick<NetworkProfile, "chainParams">;
  /** MAINNET_GATEWAYS, BOOTNODE_ENODE and BOOTNODE_ENR as the build gets them. */
  readonly gateways: string | undefined;
  readonly enodes: string | undefined;
  readonly enrs: string | undefined;
}

/**
 * @param enr - An "enr:…" record.
 * @returns Its IPv4 address, or null when it has none or does not decode.
 */
export function enrIpv4(enr: string): string | null {
  try {
    const base64 = enr
      .slice(ENR_PREFIX.length)
      .replaceAll("-", "+")
      .replaceAll("_", "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const fields = decodeRlp(decodeBase64(padded));
    if (!Array.isArray(fields)) return null;
    for (let i = ENR_FIRST_KEY_INDEX; i + 1 < fields.length; i += 2) {
      if (toUtf8String(hexlify(fields[i] as string)) !== "ip") continue;
      const bytes = Buffer.from((fields[i + 1] as string).slice(2), "hex");
      return bytes.length === IPV4_BYTES ? bytes.join(".") : null;
    }
    return null;
  } catch {
    // Not an ENR that decodes; the caller reports it as "no address".
    return null;
  }
}

/** One boot node per server, and none anywhere else (a devnet one, say). */
function findHostProblems(
  name: string,
  hosts: readonly (string | null)[],
  servers: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  const foreign = hosts.filter((host) => host === null || !servers.has(host));
  if (foreign.length > 0) {
    problems.push(
      `${name}: ${foreign.length} of ${hosts.length} entries are not on a server of MAINNET_GATEWAYS`,
    );
  }
  const covered = new Set(hosts.filter((h) => h !== null && servers.has(h)));
  if (covered.size < servers.size) {
    problems.push(
      `${name}: ${servers.size - covered.size} of ${servers.size} servers have no entry`,
    );
  }
  if (hosts.length > servers.size) {
    problems.push(`${name}: more entries than servers`);
  }
  return problems;
}

/** Runs a parser of the app; its error becomes a problem. */
function parsed<T>(
  problems: string[],
  parse: () => readonly T[],
): readonly T[] {
  try {
    return parse();
  } catch (err) {
    problems.push((err as Error).message);
    return [];
  }
}

/**
 * @param config - The mainnet profile and the build variables.
 * @returns Everything that keeps this build from being a 1912 release; empty
 *   when it may be released.
 */
export function findReleaseProblems(config: ReleaseConfig): string[] {
  const problems: string[] = [];
  if (config.profile.chainParams === null) {
    problems.push(
      "The mainnet profile still has the placeholder chain config (chainParams is null)",
    );
  }
  const gateways = parsed(problems, () =>
    parseGatewayEndpoints("MAINNET_GATEWAYS", config.gateways),
  );
  const servers = new Set(gateways.map((g) => new URL(g.rpcUrl).hostname));
  if (servers.size < MIN_SERVERS) {
    problems.push(
      `MAINNET_GATEWAYS names ${servers.size} servers, a release needs ${MIN_SERVERS}`,
    );
  }

  const enodes = parseBootnodeList(config.enodes ?? "");
  if (enodes.invalid.length > 0) {
    problems.push("BOOTNODE_ENODE holds an entry that is not an enode URL");
  }
  const enodeHosts = enodes.enodes.map((e) => parseEnode(e)?.host ?? null);
  problems.push(...findHostProblems("BOOTNODE_ENODE", enodeHosts, servers));

  const enrs = parsed(problems, () => nimbusBootstrapEnrs("", config.enrs));
  const enrHosts = enrs.map(enrIpv4);
  problems.push(...findHostProblems("BOOTNODE_ENR", enrHosts, servers));
  return problems;
}
