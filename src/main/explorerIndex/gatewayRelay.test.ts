import { describe, expect, it, vi } from "vitest";
import type { IndexWorkerMessage } from "./indexWorkerProtocol";
import { BlockSourceError } from "./blockSource";
import { relayGatewayBatch } from "./gatewayRelay";
import { createRelayClient } from "./relayClient";

vi.mock("../network/gatewayRpc", () => ({
  callGatewayRpc: vi.fn(async (_selector: unknown, method: string) => ({
    result: `${method} answer`,
  })),
}));

const REQUESTS = [
  { method: "eth_blockNumber", params: [] },
  { method: "eth_syncing", params: [] },
] as const;

describe("relayGatewayBatch (main)", () => {
  it("answers one envelope per request, in order", async () => {
    const selector = {} as Parameters<typeof relayGatewayBatch>[0];

    expect(await relayGatewayBatch(selector, REQUESTS)).toEqual([
      { result: "eth_blockNumber answer" },
      { result: "eth_syncing answer" },
    ]);
  });

  it("answers error envelopes before the gateways start", async () => {
    const replies = await relayGatewayBatch(null, REQUESTS);

    expect(replies).toHaveLength(2);
    expect(replies.every((reply) => "error" in reply)).toBe(true);
  });
});

describe("createRelayClient (worker)", () => {
  const sent: IndexWorkerMessage[] = [];
  const client = createRelayClient((message) => sent.push(message));

  it("resolves a batch with main's reply of the same id", async () => {
    const answer = client.sendBatch(REQUESTS, new AbortController().signal);
    const posted = sent.at(-1) as Extract<IndexWorkerMessage, { type: "rpc" }>;

    client.settle(posted.id + 100, [{ result: "other" }, { result: "other" }]);
    client.settle(posted.id, [{ result: "0x1" }, { result: false }]);

    expect(posted.requests).toEqual(REQUESTS);
    expect(await answer).toEqual([{ result: "0x1" }, { result: false }]);
  });

  it("rejects a short reply as a source error", async () => {
    const answer = client.sendBatch(REQUESTS, new AbortController().signal);
    const posted = sent.at(-1) as Extract<IndexWorkerMessage, { type: "rpc" }>;

    client.settle(posted.id, [{ result: "0x1" }]);

    await expect(answer).rejects.toThrow(BlockSourceError);
  });

  it("rejects when the indexer stops", async () => {
    const stop = new AbortController();
    const answer = client.sendBatch(REQUESTS, stop.signal);

    stop.abort();

    await expect(answer).rejects.toThrow(BlockSourceError);
  });
});
