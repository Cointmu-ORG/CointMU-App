import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServerRpcClient, ServerUnreachableError } from "./serverRpcClient";

const URL_A = "http://rpc-a.test.invalid:8585";
const URL_B = "http://rpc-b.test.invalid:8585";
const TIMEOUT_MS = 3000;

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });
}

/** A fetch that never answers until its signal aborts. */
function hangingFetch(_url: string, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("timed out", "TimeoutError")),
    );
  });
}

describe("ServerRpcClient", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("falls over to the second server when the first times out, and starts there next time", async () => {
    fetchMock.mockImplementation((url, init) =>
      url === URL_A
        ? hangingFetch(url as string, init)
        : Promise.resolve(
            jsonResponse({ jsonrpc: "2.0", id: 1, result: "0x1" }),
          ),
    );
    const client = new ServerRpcClient([URL_A, URL_B], TIMEOUT_MS);

    const pending = client.call("eth_blockNumber", []);
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    expect(await pending).toEqual({ result: "0x1" });

    fetchMock.mockClear();
    await client.call("eth_blockNumber", []);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(URL_B);
  });

  it("returns the server's JSON-RPC error without failing over", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        jsonrpc: "2.0",
        id: 1,
        error: { code: -32000, message: "header not found" },
      }),
    );
    const client = new ServerRpcClient([URL_A, URL_B], TIMEOUT_MS);

    expect(await client.call("eth_getBlockByNumber", ["0x5", false])).toEqual({
      error: { code: -32000, message: "header not found" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses eth_sendRawTransaction without contacting any server", async () => {
    const client = new ServerRpcClient([URL_A], TIMEOUT_MS);

    const envelope = await client.call("eth_sendRawTransaction", ["0x01"]);

    expect(envelope).toMatchObject({ error: { code: -32601 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports unreachable once when every server fails, and answers an error", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const client = new ServerRpcClient([URL_A, URL_B], TIMEOUT_MS);
    const listener = vi.fn();
    client.onReachabilityChange(listener);

    const first = await client.call("eth_blockNumber", []);
    await client.call("eth_blockNumber", []);
    await client.call("eth_blockNumber", []);

    expect(first).toMatchObject({ error: { code: -32603 } });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith("unreachable");
    expect(client.reachability()).toBe("unreachable");
  });

  it("stays reachable when one call fails between answers", async () => {
    const answer = (): Response =>
      jsonResponse({ jsonrpc: "2.0", id: 1, result: "0x1" });
    fetchMock.mockResolvedValueOnce(answer());
    fetchMock.mockRejectedValueOnce(new TypeError("timed out"));
    fetchMock.mockResolvedValueOnce(answer());
    fetchMock.mockRejectedValueOnce(new TypeError("timed out"));
    const client = new ServerRpcClient([URL_A], TIMEOUT_MS);
    const listener = vi.fn();
    client.onReachabilityChange(listener);

    for (let i = 0; i < 4; i++) await client.call("eth_blockNumber", []);

    expect(listener.mock.calls).toEqual([["reachable"]]);
  });

  it.each([413, 429])(
    "does not call a server that answers HTTP %i unreachable",
    async (status) => {
      fetchMock.mockImplementation(
        async () => new Response("refused", { status }),
      );
      const client = new ServerRpcClient([URL_A], TIMEOUT_MS);

      const first = await client.call("eth_blockNumber", []);
      await client.call("eth_blockNumber", []);

      expect(first).toMatchObject({ error: { code: -32603 } });
      expect(client.reachability()).not.toBe("unreachable");
    },
  );

  it("reports reachable again after a server answers", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    fetchMock.mockResolvedValue(
      jsonResponse({ jsonrpc: "2.0", id: 1, result: "0x1" }),
    );
    const client = new ServerRpcClient([URL_A], TIMEOUT_MS);
    const listener = vi.fn();
    client.onReachabilityChange(listener);

    for (let i = 0; i < 3; i++) await client.call("eth_blockNumber", []);

    expect(listener.mock.calls).toEqual([["unreachable"], ["reachable"]]);
  });

  it("answers an error and reports unreachable when the build has no servers", async () => {
    const client = new ServerRpcClient([], TIMEOUT_MS);

    expect(await client.call("eth_blockNumber", [])).toMatchObject({
      error: { code: -32603 },
    });
    expect(client.reachability()).toBe("unreachable");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts a batch with the same failover and throws when no server answers", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    fetchMock.mockResolvedValueOnce(
      jsonResponse([{ jsonrpc: "2.0", id: 0, result: "0x2" }]),
    );
    const client = new ServerRpcClient([URL_A, URL_B], TIMEOUT_MS);
    const body = [
      { jsonrpc: "2.0", id: 0, method: "eth_blockNumber", params: [] },
    ];

    expect(await client.postBatch(body, new AbortController().signal)).toEqual([
      { jsonrpc: "2.0", id: 0, result: "0x2" },
    ]);
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(
      client.postBatch(body, new AbortController().signal),
    ).rejects.toThrow(ServerUnreachableError);
  });

  it("refuses a batch that carries a non-read method", async () => {
    const client = new ServerRpcClient([URL_A], TIMEOUT_MS);
    const body = [
      {
        jsonrpc: "2.0",
        id: 0,
        method: "eth_sendRawTransaction",
        params: ["0x01"],
      },
    ];

    await expect(
      client.postBatch(body, new AbortController().signal),
    ).rejects.toThrow(/eth_sendRawTransaction/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
