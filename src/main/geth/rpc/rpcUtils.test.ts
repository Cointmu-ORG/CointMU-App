import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServerRpcClient } from "../../serverRpc/serverRpcClient";
import { callGethIpc } from "./gethIpcClient";
import { callGethRpcRaw } from "./rpcUtils";

const SERVER_URL = "http://rpc-a.test.invalid:8585";
const UNUSED_PORT = 0;

vi.mock("../../serverRpc/serverRpc", () => ({
  getServerRpc: () => serverClient,
}));
vi.mock("./gethIpcClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./gethIpcClient")>()),
  callGethIpc: vi.fn(),
}));

let serverClient: ServerRpcClient;

describe("callGethRpcRaw in the read-only app", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x2a" })),
    );
    vi.stubGlobal("fetch", fetchMock);
    serverClient = new ServerRpcClient([SERVER_URL]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads from the CointMU servers, never from a local node", async () => {
    const envelope = await callGethRpcRaw(UNUSED_PORT, "eth_blockNumber");

    expect(envelope).toEqual({ result: "0x2a" });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([SERVER_URL]);
  });

  it("refuses eth_sendRawTransaction before any request leaves the app", async () => {
    const envelope = await callGethRpcRaw(
      UNUSED_PORT,
      "eth_sendRawTransaction",
      ["0x02f8"],
    );

    expect(envelope).toHaveProperty("error.code", -32601);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers node control methods with an error and touches no IPC", async () => {
    const envelope = await callGethRpcRaw(UNUSED_PORT, "miner_start", []);

    expect(envelope).toEqual({ error: expect.any(Object) });
    expect(callGethIpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
