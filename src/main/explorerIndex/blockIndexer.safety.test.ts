import { readdirSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ExplorerIndexPhase } from "../../bridge/types";
import { buildChain, FakeBlockSource } from "./blockIndex.fixtures";
import { BATCH_BLOCKS, StepOutcome } from "./blockIndexer";
import {
  allTime,
  MINER_A,
  MINER_B,
  NOW,
  stepUntilIdle,
  setUpIndexerHarness,
} from "./blockIndexer.harness";

const { dir, indexerFor, stopAll, storedRows } = setUpIndexerHarness();

describe("BlockIndexer keeps the index (design 4.1)", () => {
  it("keeps the highest finalized block a source reported", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 60, headTime: NOW }),
    );
    source.finalized = 50;
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);
    source.finalized = 40;
    await indexer.step();
    await stopAll();

    const db = new DatabaseSync(join(dir(), "blocks.sqlite"), {
      readOnly: true,
    });
    const row = db
      .prepare("SELECT value FROM meta WHERE key = 'finalizedNumber'")
      .get() as { value: string };
    db.close();
    expect(row.value).toBe("50");
  });

  it("stops and keeps the rows when the source runs a different genesis", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 30, headTime: NOW, minerOf: () => MINER_A }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);
    vi.spyOn(console, "error").mockImplementation(() => {});

    source.chain = buildChain({
      length: 30,
      headTime: NOW,
      forkFrom: 0,
      fork: 2,
      minerOf: () => MINER_B,
    });
    await stepUntilIdle(indexer);

    expect(indexer.status().phase).toBe(ExplorerIndexPhase.SOURCE_MISMATCH);
    expect(allTime(indexer).miners).toEqual([{ address: MINER_A, blocks: 29 }]);
  });

  it("stops when a backfill batch does not link to the index", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 3 * BATCH_BLOCKS, headTime: NOW }),
    );
    const indexer = indexerFor(source);
    await indexer.step();
    await indexer.step();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const low = indexer.status().lowestBlock ?? 0;
    source.chain = buildChain({
      length: 3 * BATCH_BLOCKS,
      headTime: NOW,
      forkFrom: 1,
      fork: 3,
    }).map((block, n) => (n >= low ? source.chain[n] : block));

    await stepUntilIdle(indexer);

    expect(indexer.status()).toMatchObject({
      phase: ExplorerIndexPhase.SOURCE_MISMATCH,
      lowestBlock: low,
    });
  });

  it("retries a store error and keeps the rows", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 30, headTime: NOW }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);
    const before = storedRows();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    source.chain = buildChain({ length: 31, headTime: NOW + 13 });
    vi.spyOn(source, "blocks").mockRejectedValueOnce(
      new Error("disk I/O error"),
    );

    indexer.start();
    await vi.waitFor(() => expect(error).toHaveBeenCalled());

    expect(storedRows()).toEqual(before);
    expect(indexer.status().phase).not.toBe(ExplorerIndexPhase.SOURCE_MISMATCH);
  });

  it("deletes the index only on the user's reset", async () => {
    const source = new FakeBlockSource(
      buildChain({ length: 30, headTime: NOW }),
    );
    const indexer = indexerFor(source);
    await stepUntilIdle(indexer);

    indexer.requestRebuild("test");
    await indexer.step();

    expect(indexer.status()).toMatchObject({
      lowestBlock: 29,
      highestBlock: 29,
    });
  });

  it("sets a corrupt database file aside and starts a new index", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    writeFileSync(join(dir(), "blocks.sqlite"), "not a database ".repeat(100));

    const indexer = indexerFor(
      new FakeBlockSource(buildChain({ length: 10, headTime: NOW })),
    );
    await stepUntilIdle(indexer);

    expect(indexer.status().phase).toBe(ExplorerIndexPhase.SYNCED);
    expect(readdirSync(dir())).toContain(`blocks.sqlite.broken-${NOW * 1000}`);
  });

  it("indexes nothing and answers empty for an index a newer CointMU made", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = new DatabaseSync(join(dir(), "blocks.sqlite"));
    db.exec("PRAGMA user_version = 3");
    db.close();
    const source = new FakeBlockSource(
      buildChain({ length: 10, headTime: NOW }),
    );

    const indexer = indexerFor(source);

    expect(await indexer.step()).toBe(StepOutcome.IDLE);
    expect(source.blockRequests).toBe(0);
    expect(allTime(indexer)).toMatchObject({
      totalBlocks: 0,
      isComplete: false,
      status: { phase: ExplorerIndexPhase.NEWER_INDEX },
    });
  });
});
