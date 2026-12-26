import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureGethIpcPath } from "../geth/rpc/rpcUtils";
import { createGatewayPool } from "../network/fakeGatewayPool.fixtures";
import { callGatewayRpc, setGatewaySelector } from "../network/gatewayRpc";
import { LOCAL_ENDPOINT_ID } from "../network/localNodeSource";
import { fullNodeProgress } from "./fullNodeProgress";
import { startLocalNodeWatch, stopLocalNodeWatch } from "./localNodeWatch";
import { gethAt, nimbusAt } from "./nodeSync.fixtures";

vi.mock("electron", () => ({ app: {}, net: {} }));

const LOCAL_BALANCE = "0x10ca1";
const SERVER_BALANCE = "0x0";

/** geth's answers on its IPC socket, by method: a result or an error. */
let geth: Record<string, { result: unknown } | { error: unknown }>;
let dir: string;
let server: Server;
let sockets: Set<Socket>;

/** Nimbus's REST answers; geth's HTTP port refuses, as with HTTP RPC off. */
const loopbackFetch = async (url: string): Promise<Response> => {
  const { pathname } = new URL(url);
  if (pathname === "/eth/v1/node/syncing")
    return Response.json({ data: nimbusAt(1000, 0) });
  if (pathname === "/eth/v1/node/peer_count")
    return Response.json({ data: { connected: "2" } });
  throw new TypeError("fetch failed");
};

beforeEach(async () => {
  geth = {
    eth_syncing: { result: false },
    net_peerCount: { result: "0x4" },
    eth_getBalance: { result: LOCAL_BALANCE },
  };
  sockets = new Set();
  dir = await mkdtemp(join(tmpdir(), "cointmu-node-watch-"));
  const socketPath = join(dir, "geth.ipc");
  server = createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding("utf8");
    socket.on("data", (line: string) => {
      const { id, method } = JSON.parse(line) as { id: number; method: string };
      socket.write(`${JSON.stringify({ id, ...geth[method] })}\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  configureGethIpcPath(socketPath);
  vi.stubGlobal("fetch", loopbackFetch);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  fullNodeProgress.enter("syncing");
});

async function stopGeth(): Promise<void> {
  sockets.forEach((socket) => socket.destroy());
  if (server.listening)
    await new Promise<void>((resolve) => server.close(() => resolve()));
}

afterEach(async () => {
  stopLocalNodeWatch();
  setGatewaySelector(null);
  configureGethIpcPath(null);
  fullNodeProgress.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await stopGeth();
  await rm(dir, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")(
  "the local node with HTTP RPC off (#262)",
  () => {
    async function caughtUpPool() {
      const pool = await createGatewayPool([{}]);
      setGatewaySelector(pool.selector);
      startLocalNodeWatch();
      await vi.waitFor(async () =>
        expect((await pool.selector.executionEndpoint())?.id).toBe(
          LOCAL_ENDPOINT_ID,
        ),
      );
      return pool;
    }

    it("counts as caught up and answers the app's reads", async () => {
      const { selector } = await caughtUpPool();

      expect(await callGatewayRpc(selector, "eth_getBalance", [])).toEqual({
        result: LOCAL_BALANCE,
      });
    });

    it("hands the read to a server once geth is gone", async () => {
      const { selector } = await caughtUpPool();
      await stopGeth();

      expect(await callGatewayRpc(selector, "eth_getBalance", [])).toEqual({
        result: SERVER_BALANCE,
      });
      expect((await selector.executionEndpoint())?.id).toBe("a");
    });

    it("passes geth's own error on without leaving it", async () => {
      const error = { code: -32000, message: "boom" };
      geth.eth_getBalance = { error };
      const { selector } = await caughtUpPool();

      expect(await callGatewayRpc(selector, "eth_getBalance", [])).toEqual({
        error,
      });
      expect((await selector.executionEndpoint())?.id).toBe(LOCAL_ENDPOINT_ID);
    });

    it("never hands node control to the app's reads", async () => {
      geth.admin_addPeer = { result: true };
      const { selector } = await caughtUpPool();

      expect(
        await callGatewayRpc(selector, "admin_addPeer", ["enode://x"]),
      ).toHaveProperty("error");
    });

    it("records the sync also when the app has no servers", async () => {
      geth.eth_syncing = { result: gethAt(50, 100) };

      startLocalNodeWatch();

      await vi.waitFor(() =>
        expect(fullNodeProgress.read()).toMatchObject({
          step: "syncing",
          sync: { geth: { percent: 50, peers: 4 } },
        }),
      );
    });
  },
);
