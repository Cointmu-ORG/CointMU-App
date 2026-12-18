import { describe, expect, it, vi } from "vitest";
import { ActivityKind } from "../../bridge/types";
import { scanWalletActivity } from "./activityScanner";
import { fetchRecentBlocks } from "./recentBlocks";

vi.mock("./recentBlocks", () => ({ fetchRecentBlocks: vi.fn() }));

const ME = "0x1111111111111111111111111111111111111111";
const OTHER = "0x2222222222222222222222222222222222222222";
const ONE_CMU_HEX = "0xde0b6b3a7640000";

const BLOCK = {
  number: "0x2",
  timestamp: "0x64",
  difficulty: "0x20000",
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
  it("returns raw kinds and confirmations, with no display text", async () => {
    vi.mocked(fetchRecentBlocks).mockResolvedValue({
      head: 2,
      blocks: [BLOCK],
    });

    const items = await scanWalletActivity([ME]);

    expect(items.map((item) => [item.id, item.kind])).toEqual([
      ["block-0x2", ActivityKind.MINING_REWARD],
      ["0xa", ActivityKind.SEND],
      ["0xb", ActivityKind.RECEIVE],
      ["0xc", ActivityKind.CONTRACT_CALL],
      ["0xd", ActivityKind.CONTRACT_DEPLOY],
    ]);
    expect(items[1]).toEqual({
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
    expect(items[4].to).toBe("");
  });

  it("shows an ERC-20 transfer to a detected token as a send of that token", async () => {
    const TOKEN = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const input =
      "0xa9059cbb" +
      OTHER.slice(2).padStart(64, "0") +
      2_500_000n.toString(16).padStart(64, "0");
    const block = {
      ...BLOCK,
      miner: OTHER,
      transactions: [{ hash: "0xf", from: ME, to: TOKEN, value: "0x0", input }],
    };
    vi.mocked(fetchRecentBlocks).mockResolvedValue({
      head: 2,
      blocks: [block],
    });

    const items = await scanWalletActivity([ME], (contract) =>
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
