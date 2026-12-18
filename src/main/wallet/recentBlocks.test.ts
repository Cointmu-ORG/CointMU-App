import { beforeEach, describe, expect, it, vi } from "vitest";

interface RpcRequest {
  readonly id: number;
  readonly method: string;
  readonly params: readonly unknown[];
}

const server = vi.hoisted(() => ({
  postBatch: vi.fn(),
  head: 0,
  missing: null as string | null,
}));

vi.mock("../serverRpc/serverRpc", () => ({
  getServerRpc: () => ({ postBatch: server.postBatch }),
}));

function answer(body: readonly RpcRequest[]): unknown[] {
  return body.map(({ id, method, params }) => {
    if (method === "eth_blockNumber") {
      return { id, result: `0x${server.head.toString(16)}` };
    }
    const number = params[0];
    return { id, result: number === server.missing ? null : { number } };
  });
}

/** Block requests only: the head check is a batch of its own. */
const blockBatches = (): number =>
  server.postBatch.mock.calls.filter(
    ([body]) => (body as RpcRequest[])[0]?.method === "eth_getBlockByNumber",
  ).length;

describe("fetchRecentBlocks", () => {
  let fetchRecentBlocks: typeof import("./recentBlocks").fetchRecentBlocks;

  beforeEach(async () => {
    vi.resetModules();
    server.head = 1000;
    server.missing = null;
    server.postBatch.mockReset();
    server.postBatch.mockImplementation(async (body: RpcRequest[]) =>
      answer(body),
    );
    ({ fetchRecentBlocks } = await import("./recentBlocks"));
  });

  it("reads the last 500 blocks, newest first, in batches of 50", async () => {
    const { head, blocks } = await fetchRecentBlocks();

    expect(head).toBe(1000);
    expect(blocks).toHaveLength(500);
    expect(blocks[0]?.number).toBe("0x3e8");
    expect(blocks[499]?.number).toBe("0x1f5");
    expect(blockBatches()).toBe(10);
  });

  it("reads no blocks again while the head stands still", async () => {
    const first = await fetchRecentBlocks();
    const second = await fetchRecentBlocks();

    expect(second).toBe(first);
    expect(blockBatches()).toBe(10);
  });

  it("shares one read between callers that overlap", async () => {
    await Promise.all([fetchRecentBlocks(), fetchRecentBlocks()]);

    expect(blockBatches()).toBe(10);
  });

  it("stops at the first failed batch and throws when it has nothing to show", async () => {
    server.postBatch.mockImplementation(async (body: RpcRequest[]) => {
      if (body[0]?.method === "eth_getBlockByNumber") throw new Error("down");
      return answer(body);
    });

    await expect(fetchRecentBlocks()).rejects.toThrow(/down/);
    expect(blockBatches()).toBe(1);
  });

  it("keeps the last full read when a later one is incomplete", async () => {
    const first = await fetchRecentBlocks();
    server.head = 1001;
    server.missing = "0x3e9";

    expect(await fetchRecentBlocks()).toBe(first);
  });

  it("leaves out the genesis block on a short chain", async () => {
    server.head = 2;

    const { blocks } = await fetchRecentBlocks();

    expect(blocks.map((block) => block.number)).toEqual(["0x2", "0x1"]);
  });
});
