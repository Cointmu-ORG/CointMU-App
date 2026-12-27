// The local node's sync over IPC with the pinned geth (#261, #262). Two geth
// processes on loopback with their own chain ID and folders: the test plays
// the consensus client over the engine API, builds a chain on the first geth
// and lets the second one, which has HTTP RPC off, sync it. Nimbus's two
// routes and the server are fakes. No outside peer, server or validator.
//
// Runs only with LOCAL_NODE_E2E=1. LOCAL_NODE_E2E_GETH names a geth binary;
// without it the test downloads the pinned one the app's way.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const root = await vi.hoisted(async () => {
  if (process.env.LOCAL_NODE_E2E !== "1") return "";
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join: joinPath } = await import("node:path");
  return mkdtempSync(joinPath(tmpdir(), "cointmu-sync-"));
});
// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({
  app: {
    getPath: () => root,
    getAppPath: () => process.cwd(),
    isPackaged: false,
  },
  net: {},
}));

import { NodeMode } from "../../bridge/types";
import { getNimbusPorts } from "../geth/process/ports";
import { requestGethIpc } from "../geth/rpc/gethIpcClient";
import { callLocalGeth } from "../geth/rpc/localGeth";
import { localNodeStatus, readNodeStatus } from "../geth/rpc/nodeStatus";
import { configureGethIpcPath } from "../geth/rpc/rpcUtils";
import { createGatewayPool } from "../network/fakeGatewayPool.fixtures";
import { callGatewayRpc, setGatewaySelector } from "../network/gatewayRpc";
import { LOCAL_ENDPOINT_ID } from "../network/localNodeSource";
import { setNodeMode } from "../network/nodeMode";
import { ensureNodeBinary, nodeBinRoot } from "../nodeBinaries";
import { createFullNodeProgress, fullNodeProgress } from "./fullNodeProgress";
import { startLocalNodeWatch, stopLocalNodeWatch } from "./localNodeWatch";
import { nimbusAt, sampleOf } from "./nodeSync.fixtures";
import { toStallProgress } from "./stallProgress";

const IS_ENABLED =
  process.env.LOCAL_NODE_E2E === "1" && process.platform !== "win32";
const GENESIS = join(
  process.cwd(),
  "src/main/geth/process/windowsShutdown.genesis.json",
);
const TEST_CHAIN_ID = 1912901;
const CHAIN_LENGTH = 200;
const FUNDED = "0x00000000000000000000000000000000000c0123";
const LOCAL_BALANCE = "0x10ca1";
const SERVER_BALANCE = "0x0";
const ZERO_HASH = `0x${"0".repeat(64)}`;
const ZERO_ADDRESS = `0x${"0".repeat(40)}`;
const RPC_TIMEOUT_MS = 5_000;
const SETUP_TIMEOUT_MS = 600_000;
const TEST_TIMEOUT_MS = 180_000;
/** Longer than two checks of the local node (12 s each). */
const WATCH_TIMEOUT_MS = 40_000;

interface Geth {
  readonly process: ChildProcess;
  readonly ipcPath: string;
  readonly log: () => string;
  /** An engine API call, signed as the consensus client. */
  readonly engine: (method: string, params: unknown[]) => Promise<unknown>;
}

const geths: Geth[] = [];
let isHeadVerified = false;
let binary: string;

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  if (address === null || typeof address === "string")
    throw new Error("no free port");
  return address.port;
}

function engineToken(secret: Buffer): string {
  const part = (value: object): string =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iat: Math.floor(Date.now() / 1000) })}`;
  const signature = createHmac("sha256", secret).update(body);
  return `${body}.${signature.digest("base64url")}`;
}

async function startGeth(
  name: string,
  syncMode: "full" | "snap",
): Promise<Geth> {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  const genesis = JSON.parse(await readFile(GENESIS, "utf8")) as {
    config: object;
  };
  const genesisPath = join(dir, "genesis.json");
  await writeFile(
    genesisPath,
    JSON.stringify({
      ...genesis,
      config: { ...genesis.config, chainId: TEST_CHAIN_ID },
      alloc: { [FUNDED]: { balance: LOCAL_BALANCE } },
    }),
  );
  await promisify(execFile)(binary, ["init", "--datadir", dir, genesisPath]);
  const secret = randomBytes(32);
  const jwtPath = join(dir, "jwt.hex");
  await writeFile(jwtPath, secret.toString("hex"), { mode: 0o600 });
  const [p2pPort, enginePort] = [await freePort(), await freePort()];
  const ipcPath = join(dir, "geth.ipc");
  const child = spawn(
    binary,
    [
      ...["--datadir", dir, "--networkid", String(TEST_CHAIN_ID)],
      ...["--nodiscover", "--netrestrict", "127.0.0.0/8", "--nat", "none"],
      ...["--syncmode", syncMode],
      ...["--port", String(p2pPort), "--ipcpath", ipcPath],
      ...["--authrpc.addr", "127.0.0.1"],
      ...["--authrpc.port", String(enginePort)],
      ...["--authrpc.jwtsecret", jwtPath],
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let log = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => (log += chunk));
  const geth: Geth = {
    process: child,
    ipcPath,
    log: () => log,
    engine: async (method, params) => {
      const response = await fetch(`http://127.0.0.1:${enginePort}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${engineToken(secret)}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
      });
      const envelope = (await response.json()) as {
        result?: unknown;
        error?: { message: string };
      };
      if (envelope.error) throw new Error(envelope.error.message);
      return envelope.result;
    },
  };
  geths.push(geth);
  await vi.waitFor(() => ipc(geth, "eth_chainId"), {
    timeout: 60_000,
    interval: 200,
  });
  return geth;
}

async function ipc(
  geth: Geth,
  method: string,
  params: unknown[] = [],
): Promise<unknown> {
  const envelope = await requestGethIpc(
    geth.ipcPath,
    method,
    params,
    RPC_TIMEOUT_MS,
  );
  if ("error" in envelope) throw new Error(envelope.error.message);
  return envelope.result;
}

async function stopGeth({ process: child }: Geth): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGINT");
  await exited;
}

const forkchoiceTo = (hash: string) => ({
  headBlockHash: hash,
  safeBlockHash: ZERO_HASH,
  finalizedBlockHash: ZERO_HASH,
});

interface Payload {
  readonly blockHash: string;
  readonly timestamp: string;
}

/** Builds CHAIN_LENGTH empty blocks. @returns The last one's payload. */
async function buildChain(geth: Geth): Promise<Payload> {
  const first = (await ipc(geth, "eth_getBlockByNumber", ["0x0", false])) as {
    hash: string;
  };
  let head: Payload = { blockHash: first.hash, timestamp: "0x0" };
  const startSeconds = Math.floor(Date.now() / 1000) - CHAIN_LENGTH;
  for (let block = 0; block < CHAIN_LENGTH; block++) {
    const started = (await geth.engine("engine_forkchoiceUpdatedV1", [
      forkchoiceTo(head.blockHash),
      {
        timestamp: `0x${(startSeconds + block).toString(16)}`,
        prevRandao: ZERO_HASH,
        suggestedFeeRecipient: ZERO_ADDRESS,
      },
    ])) as { payloadId: string | null };
    if (started.payloadId === null)
      throw new Error(`no payload: ${JSON.stringify(started)} ${geth.log()}`);
    head = (await geth.engine("engine_getPayloadV1", [
      started.payloadId,
    ])) as Payload;
    await geth.engine("engine_newPayloadV1", [head]);
  }
  await geth.engine("engine_forkchoiceUpdatedV1", [
    forkchoiceTo(head.blockHash),
    null,
  ]);
  return head;
}

/** Nimbus's REST routes; every other request is real. */
function fakeNimbus(realFetch: typeof fetch): typeof fetch {
  const nimbusHost = `127.0.0.1:${getNimbusPorts().rest}`;
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.host !== nimbusHost) return realFetch(input, init);
    return Response.json({
      data: url.pathname.endsWith("/peer_count")
        ? { connected: "2" }
        : nimbusAt(1000, 0, !isHeadVerified),
    });
  };
}

describe.skipIf(!IS_ENABLED)("a real geth with HTTP RPC off", () => {
  let source: Geth;
  let local: Geth;
  let head: Payload;

  beforeAll(async () => {
    binary =
      process.env.LOCAL_NODE_E2E_GETH ??
      (await ensureNodeBinary("geth", {
        binRoot: nodeBinRoot(root),
        confirmDownload: async () => true,
        fetchImpl: (url, init) => fetch(url, init),
      }));
    // An empty geth builds no blocks in snap mode, which the app uses.
    source = await startGeth("source", "full");
    head = await buildChain(source);
    local = await startGeth("local", "snap");
    configureGethIpcPath(local.ipcPath);
    setNodeMode(NodeMode.FULL);
    vi.stubGlobal("fetch", fakeNimbus(fetch));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    stopLocalNodeWatch();
    setGatewaySelector(null);
    configureGethIpcPath(null);
    fullNodeProgress.clear();
    setNodeMode(NodeMode.LIGHT);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await Promise.all(geths.map(stopGeth));
    await rm(root, { recursive: true, force: true });
  }, SETUP_TIMEOUT_MS);

  it(
    "is never synced before its head is, then serves the app over IPC",
    async () => {
      const { selector } = await createGatewayPool([{}]);
      setGatewaySelector(selector);
      fullNodeProgress.enter("syncing");
      startLocalNodeWatch();

      // No target yet: the server is in sync, the local node is not.
      await vi.waitFor(() =>
        expect(fullNodeProgress.lastSample()?.gethPeers).toBe(0),
      );
      expect(await readNodeStatus(0)).toMatchObject({
        isOnline: true,
        isWaiting: true,
        peers: 0,
      });

      await local.engine("engine_newPayloadV1", [head]);
      await local.engine("engine_forkchoiceUpdatedV1", [
        forkchoiceTo(head.blockHash),
        null,
      ]);
      const { enode } = (await ipc(source, "admin_nodeInfo")) as {
        enode: string;
      };
      await ipc(local, "admin_addPeer", [enode]);

      // Every real answer on the way, read as the tray and the watchdog do.
      const progress = createFullNodeProgress(Date.now);
      progress.enter("syncing");
      const readings: string[] = [];
      await vi.waitFor(
        async () => {
          const syncing = await callLocalGeth(
            "eth_syncing",
            [],
            RPC_TIMEOUT_MS,
          );
          progress.sample(
            sampleOf({
              gethSyncing: "result" in syncing ? syncing.result : null,
              nimbusSyncing: nimbusAt(1000, 0, true),
            }),
          );
          const status = localNodeStatus(
            progress.read(),
            progress.lastSample(),
          );
          readings.push(
            status.isWaiting ? "waiting" : `${status.syncPercent}%`,
            `watchdog: ${toStallProgress(progress.lastSample())?.state}`,
          );
          expect(await ipc(local, "eth_blockNumber")).toBe(
            `0x${CHAIN_LENGTH.toString(16)}`,
          );
        },
        { timeout: 90_000, interval: 50 },
      );
      // Two per read: at least one came before the head was there.
      expect(readings.length).toBeGreaterThan(2);
      expect(readings).not.toContain("null%");
      expect(readings).not.toContain("watchdog: ok");
      expect((await selector.executionEndpoint())?.id).toBe("a");

      isHeadVerified = true;
      await vi.waitFor(
        async () =>
          expect((await selector.executionEndpoint())?.id).toBe(
            LOCAL_ENDPOINT_ID,
          ),
        { timeout: WATCH_TIMEOUT_MS, interval: 200 },
      );
      expect(
        await callGatewayRpc(selector, "eth_getBlockByNumber", [
          "latest",
          false,
        ]),
      ).toMatchObject({ result: { hash: head.blockHash } });
      expect(
        await callGatewayRpc(selector, "eth_getBalance", [FUNDED, "latest"]),
      ).toEqual({ result: LOCAL_BALANCE });
      expect(
        await callGatewayRpc(selector, "admin_addPeer", [enode]),
      ).toHaveProperty("error");
      expect(await readNodeStatus(0)).toMatchObject({
        isOnline: true,
        isWaiting: false,
        syncPercent: null,
        peers: 1,
      });
      expect(toStallProgress(fullNodeProgress.lastSample())).toEqual({
        state: "ok",
      });
      // The engine API is the only HTTP server geth opened.
      const httpServers = local
        .log()
        .split("\n")
        .filter((line) => line.includes("HTTP server started"));
      expect(httpServers).toHaveLength(1);
      expect(httpServers[0]).toContain("auth=true");

      await stopGeth(local);
      expect(
        await callGatewayRpc(selector, "eth_getBalance", [FUNDED, "latest"]),
      ).toEqual({ result: SERVER_BALANCE });
    },
    TEST_TIMEOUT_MS,
  );
});
