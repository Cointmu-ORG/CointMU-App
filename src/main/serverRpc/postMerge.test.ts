import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseBlock } from "../explorerIndex/blockSource";
import { toSyncProgress } from "../geth/rpc/syncProgress";
import { erc20Contracts, type RawLog } from "../tokens/tokenScanner";
import {
  fetchNetworkInsights,
  scanWalletActivity,
} from "../wallet/activityScanner";
import { ActivityKind } from "../../bridge/types";
import {
  postMerge,
  recordedBlock,
  recordedResponse,
} from "./fixtures/postMerge";

const server = vi.hoisted(() => ({
  calls: [] as string[],
  answer: (() => ({})) as (method: string, params: unknown[]) => unknown,
}));

vi.mock("./serverRpc", () => ({
  getServerRpc: () => ({
    postBatch: async (
      body: { id: number; method: string; params: unknown[] }[],
    ) =>
      body.map(({ id, method, params }) => {
        server.calls.push(method);
        return {
          jsonrpc: "2.0",
          id,
          ...(server.answer(method, params) as object),
        };
      }),
  }),
}));

const LATEST = recordedBlock("latest");
const LATEST_NUMBER = parseInt(String(LATEST.number), 16);
const SYNTHETIC_TX = postMerge.syntheticTransaction.result;
const FEE_RECIPIENT = String(LATEST.miner);

/** A PoS chain whose head is the recorded block holding the synthetic transaction. */
function answerFromFixture(method: string, params: unknown[]): unknown {
  if (method === "eth_blockNumber") {
    return { result: String(LATEST.number) };
  }
  if (method === "eth_getBlockByNumber") {
    if (params[0] !== LATEST.number) {
      return { result: { ...LATEST, number: params[0], transactions: [] } };
    }
    return { result: { ...LATEST, transactions: [SYNTHETIC_TX] } };
  }
  return recordedResponse(method);
}

beforeEach(() => {
  server.calls = [];
  server.answer = answerFromFixture;
});

describe("geth 1.17 post-merge blocks", () => {
  it("parses the finalized and genesis blocks", () => {
    const finalized = recordedBlock("finalized");

    expect(
      parseBlock(finalized, parseInt(String(finalized.number), 16)),
    ).toEqual({
      number: parseInt(String(finalized.number), 16),
      hash: finalized.hash,
      parentHash: finalized.parentHash,
      timestamp: parseInt(String(finalized.timestamp), 16),
      miner: finalized.miner,
    });
    expect(parseBlock(recordedBlock("0x0"), 0).number).toBe(0);
  });

  it("reads sync progress from a head without totalDifficulty", () => {
    expect(LATEST).not.toHaveProperty("totalDifficulty");

    expect(
      toSyncProgress({
        syncing: recordedResponse("eth_syncing").result,
        blockNumber: recordedResponse("eth_blockNumber").result,
        peers: [],
        latestBlock: LATEST,
      }),
    ).toEqual({ localBlock: 0x548a, isBehind: false, peers: 0 });
  });

  it("finds a wallet's transaction in a PoS block", async () => {
    const activity = await scanWalletActivity([String(SYNTHETIC_TX.to)]);

    expect(activity).toEqual([
      expect.objectContaining({
        kind: ActivityKind.RECEIVE,
        hash: SYNTHETIC_TX.hash,
        amount: "1.00",
        blockNumber: LATEST_NUMBER,
      }),
    ]);
  });

  it("gives the fee recipient of a PoS block no mining reward", async () => {
    const activity = await scanWalletActivity([FEE_RECIPIENT]);

    expect(activity.map((item) => item.kind)).not.toContain(
      ActivityKind.MINING_REWARD,
    );
  });

  it("builds network insights without eth_coinbase, which geth 1.17 lacks", async () => {
    const insights = await fetchNetworkInsights();

    expect(insights).toMatchObject({
      isOnline: true,
      height: LATEST_NUMBER,
      transactions: 1,
      difficulty: 0,
      coinbase: "",
    });
    expect(server.calls).not.toContain("eth_coinbase");
  });

  it("finds no token contracts in the recorded empty eth_getLogs", () => {
    const logs = recordedResponse("eth_getLogs").result as RawLog[];

    expect(erc20Contracts(logs)).toEqual([]);
  });
});
