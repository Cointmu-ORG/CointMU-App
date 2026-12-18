import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { recordedBlock } from "../serverRpc/fixtures/postMerge";
import {
  BlockSourceError,
  createHttpBlockSource,
  parseBlock,
} from "./blockSource";

/** A loopback URL nothing listens on: the connection is refused at once. */
const REFUSING_URL = "http://127.0.0.1:1";

const RAW_BLOCK = {
  number: "0x2a",
  hash: "0x" + "AB".repeat(32),
  parentHash: "0x" + "cd".repeat(32),
  timestamp: "0x6553f100",
  miner: "0x" + "Ef".repeat(20),
  transactions: [],
};

describe("parseBlock", () => {
  it("keeps the header fields, lowercased", () => {
    expect(parseBlock(RAW_BLOCK, 42)).toEqual({
      number: 42,
      hash: "0x" + "ab".repeat(32),
      parentHash: "0x" + "cd".repeat(32),
      timestamp: 0x6553f100,
      miner: "0x" + "ef".repeat(20),
    });
  });

  it.each([
    ["a missing block", null, 42],
    ["another height", RAW_BLOCK, 43],
    ["a short hash", { ...RAW_BLOCK, hash: "0xab" }, 42],
    ["a bad miner", { ...RAW_BLOCK, miner: "miner" }, 42],
    ["a decimal timestamp", { ...RAW_BLOCK, timestamp: 1700000000 }, 42],
  ])("rejects %s", (_, raw, expected) => {
    expect(() => parseBlock(raw, expected)).toThrow(BlockSourceError);
  });

  it("accepts a recorded geth 1.17 proof-of-stake block", () => {
    expect(parseBlock(recordedBlock("latest"), 0x548a)).toEqual({
      number: 0x548a,
      hash: "0x303a1920e130b244416e530471960f168481bb74d8addc7b3ef5e2e1f60e3c85",
      parentHash:
        "0x70057b4c6bc53ac8ab101402de34db283cb600c474f45af6ee24e22ec0b8ea6f",
      timestamp: 0x6b244796,
      miner: "0x189eaca574d8a2e793d6c2300acc5c98c5e020b8",
    });
    expect(parseBlock(recordedBlock("0x0"), 0).miner).toBe(
      "0x0000000000000000000000000000000000000000",
    );
  });
});

describe("createHttpBlockSource", () => {
  let server: Server | null = null;

  afterEach(() => {
    server?.close();
    server = null;
  });

  /** Starts a fake node that answers each JSON-RPC batch with `reply(request)`. */
  async function fakeNode(
    reply: (request: { id: number; params: unknown[] }) => unknown,
    shouldReverse = false,
  ): Promise<number> {
    const node = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        const replies = (
          JSON.parse(body) as { id: number; params: unknown[] }[]
        ).map(reply);
        res.end(JSON.stringify(shouldReverse ? replies.reverse() : replies));
      });
    });
    server = node;
    await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
    return (node.address() as AddressInfo).port;
  }

  const urlOf = (port: number): string => `http://127.0.0.1:${port}`;

  it("reads the chain head from the second server when the first refuses", async () => {
    // eth_blockNumber, genesis block, eth_syncing: the chainHead batch order.
    const results: unknown[] = ["0x548a", recordedBlock("0x0"), false];
    const port = await fakeNode(({ id }) => ({
      jsonrpc: "2.0",
      id,
      result: results[id],
    }));

    await expect(
      createHttpBlockSource([REFUSING_URL, urlOf(port)]).chainHead(
        new AbortController().signal,
      ),
    ).resolves.toEqual({
      head: 0x548a,
      genesisHash:
        "0xe2c62937b1045203b3fa86a57fc67eb0f63611e5f0392b0e18f83a2294e9d802",
      isSyncing: false,
    });
  });

  it("matches batch replies to requests by id", async () => {
    const port = await fakeNode(
      ({ id, params }) => ({
        jsonrpc: "2.0",
        id,
        result: { ...RAW_BLOCK, number: params[0] },
      }),
      true,
    );

    const blocks = await createHttpBlockSource([urlOf(port)]).blocks(
      [7, 8, 9],
      new AbortController().signal,
    );

    expect(blocks.map((block) => block.number)).toEqual([7, 8, 9]);
  });

  it("fails the whole batch on one error entry", async () => {
    const port = await fakeNode(({ id }) =>
      id === 1
        ? {
            jsonrpc: "2.0",
            id,
            error: { code: -32000, message: "header not found" },
          }
        : { jsonrpc: "2.0", id, result: RAW_BLOCK },
    );

    await expect(
      createHttpBlockSource([urlOf(port)]).blocks(
        [42, 42],
        new AbortController().signal,
      ),
    ).rejects.toThrow(BlockSourceError);
  });
});
