import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDevnetConfig } from "../../network/devnetConfig";
import { GatewayUnreachableError } from "../../network/gatewayHttp";
import { callLocalGeth } from "./localGeth";
import { configureGethIpcPath } from "./rpcUtils";

const TIMEOUT_MS = 2_000;
const METHOD_NOT_FOUND = -32601;

const fetchFn = vi.fn();
let dir: string;
let server: Server | null = null;
let connections: number;

/** Plays geth on its IPC socket. */
async function listen(
  onRequest: (request: { id: number; method: string }, socket: Socket) => void,
): Promise<void> {
  const socketPath = join(dir, "geth.ipc");
  const created = createServer((socket) => {
    connections += 1;
    socket.setEncoding("utf8");
    socket.on("data", (line: string) => onRequest(JSON.parse(line), socket));
  });
  server = created;
  await new Promise<void>((resolve) => created.listen(socketPath, resolve));
  configureGethIpcPath(socketPath);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "cointmu-local-geth-"));
  connections = 0;
  fetchFn.mockReset().mockRejectedValue(new TypeError("fetch failed"));
  vi.stubGlobal("fetch", fetchFn);
});

afterEach(async () => {
  configureGethIpcPath(null);
  setDevnetConfig(null);
  vi.unstubAllGlobals();
  await new Promise<void>((resolve) =>
    server ? server.close(() => resolve()) : resolve(),
  );
  server = null;
  await rm(dir, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("callLocalGeth over IPC", () => {
  it("answers while geth has no HTTP endpoint", async () => {
    await listen(({ id }, socket) =>
      socket.write(`${JSON.stringify({ id, result: false })}\n`),
    );

    await expect(callLocalGeth("eth_syncing", [], TIMEOUT_MS)).resolves.toEqual(
      { result: false },
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([
    "admin_addPeer",
    "miner_start",
    "eth_sendTransaction",
    "debug_x",
    // IPC would confirm it, and the closed socket would end it at once.
    "eth_subscribe",
    "eth_unsubscribe",
  ])("refuses %s without asking geth", async (method) => {
    await listen(() => undefined);

    await expect(callLocalGeth(method, [], TIMEOUT_MS)).resolves.toEqual({
      error: {
        code: METHOD_NOT_FOUND,
        message: `Method ${method} is not available`,
      },
    });
    expect(connections).toBe(0);
  });

  it("passes geth's own error on as an answer", async () => {
    const error = { code: -32000, message: "boom" };
    await listen(({ id }, socket) =>
      socket.write(`${JSON.stringify({ id, error })}\n`),
    );

    await expect(callLocalGeth("eth_call", [], TIMEOUT_MS)).resolves.toEqual({
      error,
    });
  });

  it("rejects when geth is gone", async () => {
    configureGethIpcPath(join(dir, "missing.ipc"));

    await expect(
      callLocalGeth("eth_syncing", [], TIMEOUT_MS),
    ).rejects.toBeInstanceOf(GatewayUnreachableError);
  });

  it("rejects when geth closes before it answers", async () => {
    await listen((_request, socket) => socket.destroy());

    await expect(
      callLocalGeth("eth_syncing", [], TIMEOUT_MS),
    ).rejects.toBeInstanceOf(GatewayUnreachableError);
  });

  it("rejects an answer that is no JSON", async () => {
    await listen((_request, socket) => socket.write("oops\n"));

    await expect(
      callLocalGeth("eth_syncing", [], TIMEOUT_MS),
    ).rejects.toBeInstanceOf(GatewayUnreachableError);
  });

  it("reads a large answer that arrives in many chunks", async () => {
    const result = "ab".repeat(4_000_000);
    await listen(({ id }, socket) =>
      socket.write(`${JSON.stringify({ id, result })}\n`),
    );

    const reply = await callLocalGeth("eth_getLogs", [], 10_000);

    expect("result" in reply && reply.result === result).toBe(true);
  });
});

describe("callLocalGeth without an IPC endpoint", () => {
  it("asks the loopback HTTP port, also when a devnet RPC is set", async () => {
    setDevnetConfig({
      rpcUrl: "http://192.0.2.7:8586",
      beaconUrl: "http://192.0.2.7:8587",
    });
    fetchFn.mockResolvedValue(Response.json({ id: 1, result: "0x1" }));

    await expect(
      callLocalGeth("eth_blockNumber", [], TIMEOUT_MS),
    ).resolves.toEqual({ result: "0x1" });
    expect(fetchFn.mock.calls[0][0]).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("rejects when that port does not answer", async () => {
    await expect(
      callLocalGeth("eth_blockNumber", [], TIMEOUT_MS),
    ).rejects.toBeInstanceOf(GatewayUnreachableError);
  });
});
