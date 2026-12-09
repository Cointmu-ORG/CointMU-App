import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  BlockSourceError,
  createBlockSource,
  createHttpBlockSource,
  parseBlock,
} from "./blockSource";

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
      difficulty: null,
      nonce: null,
      withdrawals: [],
    });
  });

  it("keeps a PoW block's difficulty in decimal and its nonce", () => {
    const block = parseBlock(
      {
        ...RAW_BLOCK,
        difficulty: "0x2000000000000001",
        nonce: "0x00000000000000FF",
      },
      42,
    );

    expect(block.difficulty).toBe("2305843009213693953");
    expect(block.nonce).toBe("0x00000000000000ff");
  });

  it("keeps a PoS block's withdrawals", () => {
    const block = parseBlock(
      {
        ...RAW_BLOCK,
        difficulty: "0x0",
        nonce: "0x0000000000000000",
        withdrawals: [
          {
            index: "0x1f",
            validatorIndex: "0x7",
            address: "0x" + "AA".repeat(20),
            amount: "0x3b9aca00",
          },
        ],
      },
      42,
    );

    expect(block.difficulty).toBe("0");
    expect(block.withdrawals).toEqual([
      {
        index: 31,
        validatorIndex: 7,
        address: "0x" + "aa".repeat(20),
        amountGwei: 1_000_000_000,
      },
    ]);
  });

  it.each([
    ["a missing block", null, 42],
    ["another height", RAW_BLOCK, 43],
    ["a short hash", { ...RAW_BLOCK, hash: "0xab" }, 42],
    ["a bad miner", { ...RAW_BLOCK, miner: "miner" }, 42],
    ["a decimal timestamp", { ...RAW_BLOCK, timestamp: 1700000000 }, 42],
    ["a decimal difficulty", { ...RAW_BLOCK, difficulty: 17 }, 42],
    ["a short nonce", { ...RAW_BLOCK, nonce: "0x01" }, 42],
    ["withdrawals that are no list", { ...RAW_BLOCK, withdrawals: {} }, 42],
    [
      "a withdrawal with a bad address",
      {
        ...RAW_BLOCK,
        withdrawals: [
          {
            index: "0x0",
            validatorIndex: "0x0",
            address: "0x12",
            amount: "0x1",
          },
        ],
      },
      42,
    ],
  ])("rejects %s", (_, raw, expected) => {
    expect(() => parseBlock(raw, expected)).toThrow(BlockSourceError);
  });
});

describe("createBlockSource.chainHead", () => {
  const GENESIS = { ...RAW_BLOCK, number: "0x0" };
  const signal = new AbortController().signal;

  it("reads the finalized block", async () => {
    const source = createBlockSource(async () => [
      { result: "0x64" },
      { result: GENESIS },
      { result: false },
      { result: { ...RAW_BLOCK, number: "0x50" } },
    ]);

    expect(await source.chainHead(signal)).toEqual({
      head: 100,
      genesisHash: GENESIS.hash.toLowerCase(),
      isSyncing: false,
      finalized: 80,
    });
  });

  it("answers no finalized block when the node has none (before the merge)", async () => {
    const source = createBlockSource(async () => [
      { result: "0x64" },
      { result: GENESIS },
      { result: { currentBlock: "0x1" } },
      { error: { code: -39001, message: "finalized block not found" } },
    ]);

    expect(await source.chainHead(signal)).toMatchObject({
      isSyncing: true,
      finalized: null,
    });
  });

  it("fails on an error for the head", async () => {
    const source = createBlockSource(async () => [
      { error: { code: -32603, message: "No CointMU servers answer" } },
      { result: GENESIS },
      { result: false },
      { result: null },
    ]);

    await expect(source.chainHead(signal)).rejects.toThrow(BlockSourceError);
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

  it("matches batch replies to requests by id", async () => {
    const port = await fakeNode(
      ({ id, params }) => ({
        jsonrpc: "2.0",
        id,
        result: { ...RAW_BLOCK, number: params[0] },
      }),
      true,
    );

    const blocks = await createHttpBlockSource(
      `http://127.0.0.1:${port}`,
    ).blocks([7, 8, 9], new AbortController().signal);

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
      createHttpBlockSource(`http://127.0.0.1:${port}`).blocks(
        [42, 42],
        new AbortController().signal,
      ),
    ).rejects.toThrow(BlockSourceError);
  });
});
