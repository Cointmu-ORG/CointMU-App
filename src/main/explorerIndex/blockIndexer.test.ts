import { describe, expect, it, vi } from "vitest";
import { ExplorerIndexPhase, MinerRange } from "../../bridge/types";
import {
  buildChain,
  FakeBlockSource,
  SECONDS_PER_DAY,
} from "./blockIndex.fixtures";
import { BATCH_BLOCKS } from "./blockIndexer";
import {
  allTime,
  MINER_A,
  MINER_B,
  NOW,
  stepUntilIdle,
  setUpIndexerHarness,
} from "./blockIndexer.harness";

const LONG_CHAIN = 5 * BATCH_BLOCKS + 7;

const { indexerFor, stopAll } = setUpIndexerHarness();

describe("BlockIndexer backfill", () => {
  it("indexes from the head down to genesis in batches, then idles", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: LONG_CHAIN, headTime: NOW }),
    );
    const indexer = indexerFor(source);

    await indexer.step();
    expect(indexer.status()).toMatchObject({
      lowestBlock: LONG_CHAIN - 1,
      highestBlock: LONG_CHAIN - 1,
    });

    await stepUntilIdle(indexer);

    expect(indexer.status()).toEqual({
      phase: ExplorerIndexPhase.SYNCED,
      lowestBlock: 0,
      highestBlock: LONG_CHAIN - 1,
      nodeHead: LONG_CHAIN - 1,
      percent: 100,
    });
    expect(allTime(indexer)).toMatchObject({
      totalBlocks: LONG_CHAIN - 1,
      isComplete: true,
    });
  });

  it("serves the recent range as complete before the backfill reaches genesis", async () => {
    // Ten-minute blocks keep the week small: a week plus ten older batches.
    const blockTimeSeconds = 600;
    const weekBlocks = (7 * SECONDS_PER_DAY) / blockTimeSeconds + 1;
    const length = weekBlocks + 10 * BATCH_BLOCKS;
    const indexer = indexerFor(
      new FakeBlockSource(
        buildChain({ length, headTime: NOW, blockTimeSeconds }),
      ),
    );

    for (let i = 0; i < Math.ceil(weekBlocks / BATCH_BLOCKS) + 2; i++)
      await indexer.step();

    const week = indexer.minerDistribution(MinerRange.WEEK, NOW);
    expect(week).toMatchObject({ isComplete: true, totalBlocks: weekBlocks });
    expect(allTime(indexer).isComplete).toBe(false);
    expect(indexer.status().phase).toBe(ExplorerIndexPhase.INDEXING);
    expect(indexer.status().percent).toBeLessThan(100);
  });

  it("resumes the backfill after a restart instead of starting over", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: LONG_CHAIN, headTime: NOW }),
    );
    const first = indexerFor(source);
    for (let i = 0; i < 3; i++) await first.step();
    const saved = first.status();
    await stopAll();
    source.blockRequests = 0;

    const second = indexerFor(source);
    expect(second.status()).toMatchObject({
      lowestBlock: saved.lowestBlock,
      highestBlock: saved.highestBlock,
    });
    await stepUntilIdle(second);

    expect(second.status().lowestBlock).toBe(0);
    // Only the blocks below the saved range were fetched: one backfill batch
    // and one tip check per step, plus the final tip check.
    const remainingBatches = Math.ceil((saved.lowestBlock ?? 0) / BATCH_BLOCKS);
    expect(remainingBatches).toBeLessThan(Math.ceil(LONG_CHAIN / BATCH_BLOCKS));
    expect(source.blockRequests).toBe(2 * remainingBatches + 1);
  });

  it("follows new blocks at the tip", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 20, headTime: NOW, minerOf: () => MINER_A }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);

    source.chain = buildChain({
      length: 25,
      headTime: NOW + 65,
      minerOf: (n) => (n < 20 ? MINER_A : MINER_B),
    });
    await stepUntilIdle(indexer);

    expect(indexer.status().highestBlock).toBe(24);
    expect(allTime(indexer).miners).toEqual([
      { address: MINER_A, blocks: 19 },
      { address: MINER_B, blocks: 5 },
    ]);
  });
});

describe("BlockIndexer in light mode", () => {
  // Hourly blocks keep seven days small: 168 blocks.
  const HOUR = 3600;
  const LIGHT_CHAIN = 400;
  const SEVEN_DAYS_BLOCKS = (7 * SECONDS_PER_DAY) / HOUR;
  const FLOOR = LIGHT_CHAIN - 1 - SEVEN_DAYS_BLOCKS;
  const lightChain = (length = LIGHT_CHAIN): FakeBlockSource =>
    new FakeBlockSource(
      buildChain({ length, headTime: NOW, blockTimeSeconds: HOUR }),
    );

  it("backfills an empty index to seven days before the head and stops there", async () => {
    const indexer = indexerFor(lightChain(), { isLightMode: true });

    await stepUntilIdle(indexer);

    expect(indexer.status()).toEqual({
      phase: ExplorerIndexPhase.SYNCED,
      lowestBlock: FLOOR,
      highestBlock: LIGHT_CHAIN - 1,
      nodeHead: LIGHT_CHAIN - 1,
      percent: 100,
    });
    expect(indexer.minerDistribution(MinerRange.WEEK, NOW).isComplete).toBe(
      true,
    );
  });

  it("keeps the seven-day floor after a restart", async () => {
    const source = lightChain();
    await stepUntilIdle(indexerFor(source, { isLightMode: true }));
    await stopAll();

    source.chain = buildChain({
      length: LIGHT_CHAIN + 3,
      headTime: NOW + 3 * HOUR,
      blockTimeSeconds: HOUR,
    });
    const second = indexerFor(source, { isLightMode: true });
    await stepUntilIdle(second);

    expect(second.status()).toMatchObject({
      lowestBlock: FLOOR,
      highestBlock: LIGHT_CHAIN + 2,
    });
  });

  it("continues a 1.x index forward and keeps its old blocks", async () => {
    const source = lightChain(50);
    const full = indexerFor(source);
    await full.step();
    await full.step();
    await stopAll();
    source.chain = buildChain({
      length: 60,
      headTime: NOW + 10 * HOUR,
      blockTimeSeconds: HOUR,
    });

    const light = indexerFor(source, { isLightMode: true });
    await stepUntilIdle(light);

    expect(light.status()).toMatchObject({
      phase: ExplorerIndexPhase.SYNCED,
      lowestBlock: 0,
      highestBlock: 59,
    });
  });

  it("continues below the light floor to genesis in full mode", async () => {
    const source = lightChain();
    await stepUntilIdle(indexerFor(source, { isLightMode: true }));
    await stopAll();

    const full = indexerFor(source, { isLightMode: false });
    await stepUntilIdle(full);

    expect(full.status()).toMatchObject({
      phase: ExplorerIndexPhase.SYNCED,
      lowestBlock: 0,
    });
  });
});

describe("BlockIndexer with an unreachable node", () => {
  it("keeps serving the index and reports the node as unreachable", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 30, headTime: NOW, minerOf: () => MINER_A }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);
    source.isReachable = false;

    indexer.start();
    await vi.waitFor(() =>
      expect(indexer.status().phase).toBe(ExplorerIndexPhase.NODE_UNREACHABLE),
    );

    expect(allTime(indexer)).toMatchObject({
      totalBlocks: 29,
      miners: [{ address: MINER_A, blocks: 29 }],
    });
  });
});
