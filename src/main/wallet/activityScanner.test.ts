import { describe, expect, it, vi } from "vitest";
import { ActivityKind } from "../../bridge/types";
import { fetchNetworkInsights, scanWalletActivity } from "./activityScanner";
import { callGethRpc } from "../geth/rpc/rpcUtils";

vi.mock("../geth/rpc/rpcUtils", () => ({
  callGethRpc: vi.fn(),
  toHex: (n: number) => `0x${n.toString(16)}`,
  safeParseHex: (v: string) => parseInt(v, 16),
}));

const ME = "0x1111111111111111111111111111111111111111";
const OTHER = "0x2222222222222222222222222222222222222222";
const ONE_CMU_HEX = "0xde0b6b3a7640000";

const BLOCK = {
  number: "0x2",
  timestamp: "0x64",
  miner: ME,
  transactions: [
    { hash: "0xa", from: ME, to: OTHER, value: ONE_CMU_HEX, input: "0x" },
    { hash: "0xb", from: OTHER, to: ME, value: ONE_CMU_HEX, input: "0x" },
    { hash: "0xc", from: ME, to: OTHER, value: "0x0", input: "0x1234" },
    { hash: "0xd", from: ME, to: null, value: "0x0", input: "0x6080" },
    { hash: "0xe", from: OTHER, to: OTHER, value: "0x0", input: "0x" },
  ],
};

describe("scanWalletActivity", () => {
  it("returns raw kinds and confirmations, and no reward for a block the wallet proposed", async () => {
    vi.mocked(callGethRpc).mockImplementation(async (_port, method, params) => {
      if (method === "eth_blockNumber") return "0x2";
      return (params as unknown[])[0] === "0x2" ? BLOCK : null;
    });

    const items = await scanWalletActivity(8545, [ME]);

    expect(items.map((item) => [item.id, item.kind])).toEqual([
      ["0xa", ActivityKind.SEND],
      ["0xb", ActivityKind.RECEIVE],
      ["0xc", ActivityKind.CONTRACT_CALL],
      ["0xd", ActivityKind.CONTRACT_DEPLOY],
    ]);
    expect(items[0]).toEqual({
      id: "0xa",
      kind: ActivityKind.SEND,
      amount: "1.00",
      timestamp: 100,
      blockNumber: 2,
      confirmations: 1,
      hash: "0xa",
      from: ME,
      to: OTHER,
    });
    expect(items[3].to).toBe("");
  });

  it("shows an ERC-20 transfer to a detected token as a send of that token", async () => {
    const TOKEN = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const input =
      "0xa9059cbb" +
      OTHER.slice(2).padStart(64, "0") +
      2_500_000n.toString(16).padStart(64, "0");
    vi.mocked(callGethRpc).mockImplementation(async (_port, method, params) => {
      if (method === "eth_blockNumber") return "0x2";
      if ((params as unknown[])[0] !== "0x2") return null;
      return {
        ...BLOCK,
        miner: OTHER,
        transactions: [
          { hash: "0xf", from: ME, to: TOKEN, value: "0x0", input },
        ],
      };
    });

    const items = await scanWalletActivity(8545, [ME], (contract) =>
      contract === TOKEN
        ? { name: "Dollar", symbol: "USD", decimals: 6 }
        : undefined,
    );

    expect(items).toEqual([
      expect.objectContaining({
        kind: ActivityKind.SEND,
        amount: "2.5",
        to: expect.stringMatching(/^0x2222/i),
        token: { address: TOKEN, symbol: "USD" },
      }),
    ]);
  });
});

describe("fetchNetworkInsights", () => {
  it("reports the finalized block, and null when the node has none", async () => {
    const block = { number: "0x5", timestamp: "0x64", transactions: [] };
    vi.mocked(callGethRpc).mockImplementation(async (_port, method, params) => {
      if (method === "eth_blockNumber") return "0x5";
      const [tag] = params as unknown[];
      if (tag === "finalized") return { ...block, number: "0x3" };
      return block;
    });

    expect((await fetchNetworkInsights(8545)).finalizedBlock).toBe(3);

    vi.mocked(callGethRpc).mockImplementation(async (_port, method, params) => {
      if (method === "eth_blockNumber") return "0x5";
      return (params as unknown[])[0] === "finalized" ? null : block;
    });

    expect((await fetchNetworkInsights(8545)).finalizedBlock).toBeNull();
  });
});
