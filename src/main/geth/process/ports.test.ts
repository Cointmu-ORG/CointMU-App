import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { createServer, type AddressInfo, type Server } from "node:net";
import { networkInterfaces } from "node:os";
import { findAvailableP2pPort, findAvailablePort } from "./ports";

const udp = vi.hoisted(() => ({ takenPorts: new Set<number>() }));
// null runs the real TCP stack; a set fakes it, with only those ports free.
const tcp = vi.hoisted(() => ({ freePorts: null as Set<number> | null }));

// A dgram socket whose bind fails for ports in udp.takenPorts.
vi.mock("node:dgram", () => ({
  createSocket: vi.fn(() => {
    const socket = new EventEmitter() as EventEmitter & {
      bind: (port: number, host: string, onBound: () => void) => void;
      close: (onClosed?: () => void) => void;
    };
    socket.bind = (port, _host, onBound) => {
      queueMicrotask(() =>
        udp.takenPorts.has(port)
          ? socket.emit("error", new Error("EADDRINUSE"))
          : onBound(),
      );
    };
    socket.close = (onClosed) => onClosed?.();
    return socket;
  }),
}));

// A net server whose listen fails with EACCES, as a Windows reserved range
// does, for ports outside tcp.freePorts.
vi.mock("node:net", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:net")>();
  const fakeServer = (freePorts: Set<number>): EventEmitter => {
    const server = new EventEmitter() as EventEmitter & {
      listen: (port: number, host: unknown, onListening: () => void) => void;
      close: (onClosed?: () => void) => void;
    };
    server.listen = (port, _host, onListening) => {
      queueMicrotask(() =>
        freePorts.has(port)
          ? onListening()
          : server.emit(
              "error",
              Object.assign(new Error("EACCES"), { code: "EACCES" }),
            ),
      );
    };
    server.close = (onClosed) => onClosed?.();
    return server;
  };
  return {
    ...actual,
    createServer: vi.fn(() =>
      tcp.freePorts ? fakeServer(tcp.freePorts) : actual.createServer(),
    ),
  };
});

const START_PORT = 8585;
const MAX_PORT_SCAN_ATTEMPTS = 50;
const ANY_IPV6_ADDR = "::";
const LOOPBACK_IPV4_ADDR = "127.0.0.1";
const ANY_IPV4_ADDR = "0.0.0.0";
const IS_WINDOWS = process.platform === "win32";
const HAS_IPV6 = Object.values(networkInterfaces())
  .flat()
  .some((iface) => iface?.family === "IPv6");

function freePorts(...free: number[]): void {
  tcp.freePorts = new Set(free);
}

/** Listens like another local service would, so the port is really taken. */
async function occupy(
  host: string,
  port = 0,
  ipv6Only = false,
): Promise<Server> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen({ port, host, ipv6Only }, resolve);
  });
  return server;
}

function portOf(server: Server): number {
  return (server.address() as AddressInfo).port;
}

function release(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

/** @returns The last port of the first excluded TCP range Windows reports, if any. */
function excludedTcpPort(): number | undefined {
  const table = execFileSync(
    "netsh",
    ["interface", "ipv4", "show", "excludedportrange", "protocol=tcp"],
    { encoding: "utf8" },
  );
  const range = /^\s*\d+\s+(\d+)/m.exec(table);
  return range ? Number(range[1]) : undefined;
}

describe("findAvailablePort", () => {
  beforeEach(() => {
    freePorts();
  });

  it("returns the start port when it is free", async () => {
    freePorts(START_PORT);

    await expect(findAvailablePort(START_PORT)).resolves.toBe(START_PORT);
  });

  it("moves past ports that are taken", async () => {
    freePorts(START_PORT + 2);

    await expect(findAvailablePort(START_PORT)).resolves.toBe(START_PORT + 2);
  });

  it("never returns the reserved port, even when it looks free", async () => {
    freePorts(START_PORT, START_PORT + 1);

    await expect(findAvailablePort(START_PORT, START_PORT)).resolves.toBe(
      START_PORT + 1,
    );
  });

  it("falls back to the start port after the scan range is exhausted", async () => {
    freePorts();

    await expect(findAvailablePort(START_PORT)).resolves.toBe(START_PORT);
    expect(createServer).toHaveBeenCalledTimes(MAX_PORT_SCAN_ATTEMPTS);
  });

  afterEach(() => {
    vi.mocked(createServer).mockClear();
  });
});

describe("findAvailablePort on real sockets", () => {
  const held: Server[] = [];

  beforeEach(() => {
    tcp.freePorts = null;
  });

  afterEach(async () => {
    await Promise.all(held.splice(0).map(release));
  });

  it("returns a port that is free", async () => {
    const probe = await occupy(ANY_IPV4_ADDR);
    const port = portOf(probe);
    await release(probe);

    await expect(findAvailablePort(port)).resolves.toBe(port);
  });

  it.each([
    ["the IPv4 wildcard", ANY_IPV4_ADDR],
    ["IPv4 loopback", LOOPBACK_IPV4_ADDR],
  ])("skips a port in use on %s", async (_label, host) => {
    const taken = await occupy(host);
    held.push(taken);

    await expect(findAvailablePort(portOf(taken))).resolves.not.toBe(
      portOf(taken),
    );
  });

  it.skipIf(!HAS_IPV6)("skips a port in use on IPv6 only", async () => {
    const taken = await occupy(ANY_IPV6_ADDR, 0, true);
    held.push(taken);

    await expect(findAvailablePort(portOf(taken))).resolves.not.toBe(
      portOf(taken),
    );
  });

  // CI reserves a range first (windows-geth-check.yml); elsewhere this runs
  // only when Hyper-V or WSL already holds one.
  it.runIf(IS_WINDOWS)("skips a port in a Windows reserved range", async () => {
    const reserved = excludedTcpPort();
    if (reserved === undefined) {
      console.warn("No excluded TCP port range on this machine; skipping.");
      return;
    }

    await expect(findAvailablePort(reserved)).resolves.not.toBe(reserved);
  });
});

describe("findAvailableP2pPort", () => {
  const P2P_PORT = 30303;

  beforeEach(() => {
    freePorts();
    udp.takenPorts.clear();
  });

  it("skips a port that is free on TCP but taken on UDP", async () => {
    freePorts(P2P_PORT, P2P_PORT + 1);
    udp.takenPorts.add(P2P_PORT);

    await expect(findAvailableP2pPort(P2P_PORT)).resolves.toBe(P2P_PORT + 1);
  });

  it("returns the configured port when it is free on TCP and UDP", async () => {
    freePorts(P2P_PORT);

    await expect(findAvailableP2pPort(P2P_PORT)).resolves.toBe(P2P_PORT);
  });

  it("skips a port that is free on UDP but taken on TCP", async () => {
    freePorts(P2P_PORT + 1);

    await expect(findAvailableP2pPort(P2P_PORT)).resolves.toBe(P2P_PORT + 1);
  });

  it("falls back to the configured port when every port is taken", async () => {
    freePorts(
      ...Array.from({ length: MAX_PORT_SCAN_ATTEMPTS }, (_, i) => P2P_PORT + i),
    );
    for (let i = 0; i < MAX_PORT_SCAN_ATTEMPTS; i++) {
      udp.takenPorts.add(P2P_PORT + i);
    }

    await expect(findAvailableP2pPort(P2P_PORT)).resolves.toBe(P2P_PORT);
  });
});
