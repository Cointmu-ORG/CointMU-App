import { createSocket } from "node:dgram";
import { createServer } from "node:net";

const MAX_PORT_SCAN_ATTEMPTS = 50;
const ANY_IPV4_ADDR = "0.0.0.0";
const LOOPBACK_IPV4_ADDR = "127.0.0.1";
const ANY_IPV6_ADDR = "::";
// Codes saying IPv6 does not exist on this machine, not that the port is taken.
const IPV6_UNAVAILABLE_CODES = new Set(["EAFNOSUPPORT", "EADDRNOTAVAIL"]);

interface TcpProbe {
  readonly host?: string;
  readonly ipv6Only?: boolean;
}

// Windows lets a wildcard and a specific address share a port, and its
// dual-stack bind does not see a v6-only socket, so each address geth binds
// is probed on its own: the wildcards for P2P, IPv4 loopback for the HTTP and
// auth RPC. ::1 is not probed: gethArgs.ts and gethProcess.ts pass 127.0.0.1
// for --http.addr and --authrpc.addr over geth 1.10.26's "localhost" default.
const TCP_PROBES: readonly TcpProbe[] = [
  {},
  { host: ANY_IPV6_ADDR, ipv6Only: true },
  { host: ANY_IPV4_ADDR },
  { host: LOOPBACK_IPV4_ADDR },
];

const DEFAULT_RPC_PORT = parseInt(process.env.GETH_HTTP_PORT || "8585", 10);
// Geth always opens the engine (auth) RPC; its fixed default 8551 collides
// with any other node on the machine, so it is scanned like the HTTP port.
const DEFAULT_AUTH_RPC_PORT = 8551;

// Nimbus's defaults (v26.11.2 book): P2P TCP and UDP 9000, QUIC 9001, REST
// 5052. Its keymanager defaults to the REST port; the app gives it its own
// (doc 2.3), so the token-protected API and the open REST API stay apart.
const DEFAULT_NIMBUS_P2P_PORT = 9000;
const DEFAULT_NIMBUS_QUIC_PORT = 9001;
const DEFAULT_NIMBUS_REST_PORT = 5052;
const DEFAULT_NIMBUS_KEYMANAGER_PORT = 5053;

/** The ports Nimbus gets: P2P and QUIC on every address, the rest loopback. */
export interface NimbusPorts {
  /** --tcp-port and --udp-port. */
  readonly p2p: number;
  /** --quic-port (UDP). */
  readonly quic: number;
  readonly rest: number;
  readonly keymanager: number;
}

let resolvedRpcPort: number = DEFAULT_RPC_PORT;
let resolvedAuthRpcPort: number = DEFAULT_AUTH_RPC_PORT;
let resolvedNimbusPorts: NimbusPorts = {
  p2p: DEFAULT_NIMBUS_P2P_PORT,
  quic: DEFAULT_NIMBUS_QUIC_PORT,
  rest: DEFAULT_NIMBUS_REST_PORT,
  keymanager: DEFAULT_NIMBUS_KEYMANAGER_PORT,
};

/** @returns The geth HTTP RPC port chosen at startup (the default until then). */
export function getRpcPort(): number {
  return resolvedRpcPort;
}

/** @returns The geth engine (auth) RPC port chosen at startup. */
export function getAuthRpcPort(): number {
  return resolvedAuthRpcPort;
}

/**
 * Picks free HTTP and auth RPC ports for geth. The auth scan skips the HTTP
 * port, which is chosen but not yet bound.
 * @returns {Promise<void>}
 */
export async function resolveGethPorts(): Promise<void> {
  resolvedRpcPort = await findAvailablePort(DEFAULT_RPC_PORT);
  resolvedAuthRpcPort = await findAvailablePort(DEFAULT_AUTH_RPC_PORT, [
    resolvedRpcPort,
  ]);
}

/** @returns The Nimbus ports chosen by resolveNimbusPorts (defaults until then). */
export function getNimbusPorts(): NimbusPorts {
  return resolvedNimbusPorts;
}

/**
 * Picks free ports for Nimbus (doc 2.3). Each scan skips the ports chosen
 * before it, geth's included, since none is bound yet.
 * @returns {Promise<void>}
 */
export async function resolveNimbusPorts(): Promise<void> {
  const taken = [resolvedRpcPort, resolvedAuthRpcPort];
  const p2p = await findAvailableP2pPort(DEFAULT_NIMBUS_P2P_PORT, taken);
  taken.push(p2p);
  const quic = await scanPorts(
    DEFAULT_NIMBUS_QUIC_PORT,
    async (port) => !taken.includes(port) && isUdpPortFree(port),
  );
  taken.push(quic);
  const rest = await findAvailablePort(DEFAULT_NIMBUS_REST_PORT, taken);
  taken.push(rest);
  const keymanager = await findAvailablePort(
    DEFAULT_NIMBUS_KEYMANAGER_PORT,
    taken,
  );
  resolvedNimbusPorts = { p2p, quic, rest, keymanager };
}

/**
 * @param error - A bind error.
 * @returns True when the error says IPv6 is missing on this machine rather
 *   than that the port is taken (EADDRINUSE) or reserved (EACCES).
 */
export function isIpv6Unavailable(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;
  return IPV6_UNAVAILABLE_CODES.has(String(error.code));
}

/**
 * Binds a throwaway TCP server and closes it again. A bind error counts as
 * taken, including EACCES from a Windows reserved range, except on the
 * IPv6-only probe of a machine without IPv6, where nothing can hold the port.
 * @param port - The port to probe.
 * @param probe - The address to bind; no host binds every address.
 * @returns True when the port can be bound on that address.
 */
function canListenTcp(port: number, probe: TcpProbe): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", (error) =>
      resolve(probe.ipv6Only === true && isIpv6Unavailable(error)),
    );
    server.listen({ port, ...probe }, () => server.close(() => resolve(true)));
  });
}

/**
 * Probes a TCP port on every address geth may bind.
 * @param port - The port to probe.
 * @returns True when the port can be bound on all of them.
 */
async function isTcpPortFree(port: number): Promise<boolean> {
  for (const probe of TCP_PROBES) {
    if (!(await canListenTcp(port, probe))) return false;
  }
  return true;
}

/**
 * Probes a UDP port by binding a throwaway socket and closing it again. Any
 * bind error counts as taken, including EACCES from a Windows reserved range.
 * @param port - The port to probe.
 * @returns True when the port can be bound on UDP.
 */
export function isUdpPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    // ponytail: udp4 only, so a v6-only socket on the port goes unseen; probe udp6 too if that ever bites.
    const socket = createSocket("udp4");
    socket.once("error", () => {
      socket.close();
      resolve(false);
    });
    socket.bind(port, ANY_IPV4_ADDR, () => socket.close(() => resolve(true)));
  });
}

/**
 * Returns the first port from startPort on that passes the probe.
 * @param startPort - The preferred port and start of the scan range.
 * @param isFree - Decides whether a candidate port can be used.
 * @returns The first free port, or startPort when none is free.
 */
async function scanPorts(
  startPort: number,
  isFree: (port: number) => Promise<boolean>,
): Promise<number> {
  const portRangeEnd = startPort + MAX_PORT_SCAN_ATTEMPTS;
  for (let candidate = startPort; candidate < portRangeEnd; candidate++) {
    if (await isFree(candidate)) return candidate;
  }
  return startPort;
}

/**
 * Scans for the first available TCP port starting from a default.
 * Binds each candidate to avoid conflicts with other local services.
 * @param startPort - The preferred port and start of the scan range.
 * @param reservedPorts - Ports already assigned but not yet bound, so a bind probe cannot see them.
 * @returns A promise resolving to the first available port number, or startPort when none is free.
 */
export function findAvailablePort(
  startPort: number,
  reservedPorts: readonly number[] = [],
): Promise<number> {
  return scanPorts(
    startPort,
    async (port) => !reservedPorts.includes(port) && isTcpPortFree(port),
  );
}

/**
 * Scans for the first P2P port that is free on both TCP (RLPx) and UDP
 * (discovery), since geth and Nimbus bind the same port number for both.
 * @param startPort - The configured listen port and start of the scan range.
 * @param reservedPorts - Ports already assigned but not yet bound.
 * @returns The first port free on TCP and UDP, or startPort when none is.
 */
export function findAvailableP2pPort(
  startPort: number,
  reservedPorts: readonly number[] = [],
): Promise<number> {
  return scanPorts(
    startPort,
    async (port) =>
      !reservedPorts.includes(port) &&
      (await isTcpPortFree(port)) &&
      isUdpPortFree(port),
  );
}
