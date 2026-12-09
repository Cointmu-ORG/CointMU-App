import { describe, expect, it, vi } from "vitest";
import { ExplorerIndexPhase } from "../../bridge/types";
import { buildChain, FakeBlockSource } from "./blockIndex.fixtures";
import { MAX_REORG_DEPTH, StepOutcome } from "./blockIndexer";
import {
  allTime,
  MINER_A,
  MINER_B,
  NOW,
  stepUntilIdle,
  setUpIndexerHarness,
} from "./blockIndexer.harness";

const { indexerFor, storedRows } = setUpIndexerHarness();

describe("BlockIndexer reorgs", () => {
  it("rolls a reorged tip back to the common block and re-indexes the new branch", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 40, headTime: NOW, minerOf: () => MINER_A }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);

    // Blocks 35+ are replaced by a branch MINER_B mined, one block longer.
    source.chain = buildChain({
      length: 41,
      headTime: NOW + 13,
      forkFrom: 35,
      fork: 1,
      minerOf: (n) => (n >= 35 ? MINER_B : MINER_A),
    });
    await stepUntilIdle(indexer);

    expect(indexer.status()).toMatchObject({
      lowestBlock: 0,
      highestBlock: 40,
    });
    expect(allTime(indexer).miners).toEqual([
      { address: MINER_A, blocks: 34 },
      { address: MINER_B, blocks: 6 },
    ]);
  });

  it("handles a same-height reorg found by the tip check", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 30, headTime: NOW, minerOf: () => MINER_A }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);

    source.chain = buildChain({
      length: 30,
      headTime: NOW,
      forkFrom: 28,
      fork: 1,
      minerOf: (n) => (n >= 28 ? MINER_B : MINER_A),
    });
    await stepUntilIdle(indexer);

    expect(allTime(indexer).miners).toEqual([
      { address: MINER_A, blocks: 27 },
      { address: MINER_B, blocks: 2 },
    ]);
  });

  it("stops and keeps every row when the reorg is deeper than MAX_REORG_DEPTH", async () => {
    const length = MAX_REORG_DEPTH + 60;
    const source = new FakeBlockSource(
      buildChain({ length, headTime: NOW, minerOf: () => MINER_A }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);
    const before = storedRows();
    vi.spyOn(console, "error").mockImplementation(() => {});

    source.chain = buildChain({
      length,
      headTime: NOW,
      forkFrom: 10,
      fork: 1,
      minerOf: (n) => (n >= 10 ? MINER_B : MINER_A),
    });
    await stepUntilIdle(indexer);
    source.blockRequests = 0;
    await indexer.step();

    expect(indexer.status().phase).toBe(ExplorerIndexPhase.SOURCE_MISMATCH);
    expect(storedRows()).toEqual(before);
    expect(source.blockRequests).toBe(0);
  });

  it("rewinds when a synced source has another block below the tip", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 40, headTime: NOW, minerOf: () => MINER_A }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);

    source.chain = buildChain({
      length: 36,
      headTime: NOW,
      forkFrom: 33,
      fork: 1,
      minerOf: (n) => (n >= 33 ? MINER_B : MINER_A),
    });
    await stepUntilIdle(indexer);

    expect(indexer.status().highestBlock).toBe(35);
    expect(allTime(indexer).miners).toContainEqual({
      address: MINER_B,
      blocks: 3,
    });
  });

  it("rewinds no lower than the finalized block, then stops", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 60, headTime: NOW }),
    );
    source.finalized = 50;
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);
    vi.spyOn(console, "error").mockImplementation(() => {});

    source.chain = buildChain({
      length: 60,
      headTime: NOW,
      forkFrom: 45,
      fork: 1,
    });
    await stepUntilIdle(indexer);

    expect(indexer.status()).toMatchObject({
      phase: ExplorerIndexPhase.SOURCE_MISMATCH,
      highestBlock: 59,
    });
  });

  it("rolls back a reorg above the finalized block", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 60, headTime: NOW }),
    );
    source.finalized = 50;
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);

    source.chain = buildChain({
      length: 61,
      headTime: NOW + 13,
      forkFrom: 55,
      fork: 1,
    });
    await stepUntilIdle(indexer);

    expect(indexer.status()).toMatchObject({
      phase: ExplorerIndexPhase.SYNCED,
      highestBlock: 60,
    });
  });
});

describe("BlockIndexer with a source behind the index", () => {
  it("waits while a syncing source is below the tip (chaindata resynced)", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: MAX_REORG_DEPTH + 50, headTime: NOW }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);
    const before = storedRows();

    // Mid-sync the source can even sit on another branch: still no rewind.
    source.chain = buildChain({
      length: 5,
      headTime: NOW,
      forkFrom: 3,
      fork: 1,
    });
    source.isSyncing = true;

    expect(await indexer.step()).toBe(StepOutcome.IDLE);
    expect(storedRows()).toEqual(before);
    expect(indexer.status().phase).not.toBe(ExplorerIndexPhase.SOURCE_MISMATCH);
  });

  it("waits while a synced source is below the index's low end", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 50, headTime: NOW }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);
    const before = storedRows();
    source.chain = source.chain.slice(0, 1);

    expect(await indexer.step()).toBe(StepOutcome.IDLE);
    expect(storedRows()).toEqual(before);
  });

  it("waits for a lagging source with the same hash at its head", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 40, headTime: NOW }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);
    const before = storedRows();

    source.chain = source.chain.slice(0, 35);

    expect(await indexer.step()).toBe(StepOutcome.IDLE);
    expect(storedRows()).toEqual(before);
    expect(indexer.status().highestBlock).toBe(39);
  });
});
