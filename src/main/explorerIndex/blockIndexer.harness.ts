import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { MinerRange } from "../../bridge/types";
import { addressOf, type FakeBlockSource } from "./blockIndex.fixtures";
import { BlockIndexer, StepOutcome, type IndexerOptions } from "./blockIndexer";

export const NOW = 1_800_000_000;
export const MINER_A = addressOf(0xa);
export const MINER_B = addressOf(0xb);
const MAX_STEPS = 1000;
const MS_PER_SECOND = 1000;

/** Steps until the indexer reports nothing left to do. */
export async function stepUntilIdle(indexer: BlockIndexer): Promise<number> {
  for (let steps = 1; steps < MAX_STEPS; steps++) {
    if ((await indexer.step()) === StepOutcome.IDLE) return steps;
  }
  throw new Error("indexer never went idle");
}

export const allTime = (
  indexer: BlockIndexer,
): ReturnType<BlockIndexer["minerDistribution"]> =>
  indexer.minerDistribution(MinerRange.ALL, NOW);

/** A fresh index directory per test, and the indexers made in it. */
export interface IndexerHarness {
  /** The test's index directory. */
  readonly dir: () => string;
  /** Creates an indexer over `source` and stops it after the test. */
  readonly indexerFor: (
    source: FakeBlockSource,
    options?: Partial<IndexerOptions>,
  ) => BlockIndexer;
  /** Stops every indexer made so far, as an app restart does. */
  readonly stopAll: () => Promise<void>;
  /** Every block row as it is stored, to prove a step changed nothing. */
  readonly storedRows: () => unknown[];
}

/** Registers the per-test directory setup and cleanup in the calling file. */
export function setUpIndexerHarness(): IndexerHarness {
  let dir = "";
  let indexers: BlockIndexer[] = [];
  const stopAll = async (): Promise<void> => {
    for (const indexer of indexers) await indexer.stop();
    indexers = [];
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "block-indexer-"));
  });
  afterEach(async () => {
    await stopAll();
    rmSync(dir, { recursive: true, force: true });
  });

  return {
    dir: () => dir,
    indexerFor: (source, options = {}) => {
      const indexer = new BlockIndexer(dir, source, {
        isLightMode: false,
        slotOf: () => null,
        nowMs: () => NOW * MS_PER_SECOND,
        ...options,
      });
      indexers.push(indexer);
      return indexer;
    },
    stopAll,
    storedRows: () => {
      const db = new DatabaseSync(join(dir, "blocks.sqlite"), {
        readOnly: true,
      });
      try {
        return db.prepare("SELECT * FROM blocks ORDER BY number").all();
      } finally {
        db.close();
      }
    },
  };
}
