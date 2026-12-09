import { rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import {
  ExplorerIndexPhase,
  type ExplorerIndexStatus,
  type MinerDistributionResult,
  type MinerRange,
} from "../../bridge/types";
import { recentHistoryStart } from "../network/lightBackfill";
import { BlockSourceError, type BlockSource } from "./blockSource";
import type { BlockStore } from "./blockStore";
import { MetaKey, type BlockRange, type IndexedBlock } from "./indexedBlock";
import { openIndex } from "./indexFiles";
import {
  findCommonBlock,
  indexStatus,
  isChain,
  isSourceBehind,
  metaNumber,
  numbersBetween,
  recordFinalized,
} from "./indexWalk";
import { buildMinerDistribution } from "./minerDistribution";

export { MAX_REORG_DEPTH } from "./indexWalk";
/** Blocks per RPC batch: one request per step. */
export const BATCH_BLOCKS = 100;
const BUSY_PAUSE_MS = 100;
// While geth imports blocks the index yields: one batch per second at most.
const SYNCING_PAUSE_MS = 1_000;
const FOLLOW_INTERVAL_MS = 5_000;
const ERROR_BACKOFF_MS = 10_000;

/** Whether a step did work (step again soon) or found nothing to do. */
export const StepOutcome = { BUSY: "busy", IDLE: "idle" } as const;
export type StepOutcome = (typeof StepOutcome)[keyof typeof StepOutcome];

/** How this run indexes. */
export interface IndexerOptions {
  /** Light mode reads gateways: a 7-day first backfill, no backfill below it (N13). */
  readonly isLightMode: boolean;
  /** The beacon slot of a PoS block, or null when the profile has no chain params. */
  readonly slotOf: (block: IndexedBlock) => number | null;
  /** Unix ms, for the names of files set aside. */
  readonly nowMs: () => number;
}

/**
 * Keeps a local index of block headers in step with a source: the local node
 * or, in light mode, the gateways. The index is one contiguous range: it
 * starts at the head, follows new blocks and backfills in the background.
 * The index is never deleted on its own (design 4.1): a source that is
 * behind is waited for, a reorg is rolled back no lower than the finalized
 * block, and any deeper disagreement stops indexing and keeps the rows. Only
 * the user's reset deletes it.
 */
export class BlockIndexer {
  private store: BlockStore | null = null;
  /** Set when there is no index this run, or when indexing stopped. */
  private haltPhase: ExplorerIndexPhase | null = null;
  private nodeHead: number | null = null;
  private isNodeReachable = true;
  private isNodeSyncing = false;
  private isRebuildRequested = false;
  private readonly stopController = new AbortController();
  private loop: Promise<void> | null = null;

  constructor(
    private readonly dir: string,
    private readonly source: BlockSource,
    private readonly options: IndexerOptions,
  ) {
    this.open();
  }

  /** Starts the background loop; a second call is a no-op. */
  start(): void {
    this.loop ??= this.run();
  }

  /** Stops the loop, aborting any request in flight, and closes the database. */
  async stop(): Promise<void> {
    this.stopController.abort();
    await this.loop;
    this.store?.close();
  }

  /** Deletes the index before the next step: only the user's reset asks for it. */
  requestRebuild(reason: string): void {
    console.warn(`[explorer-index] Rebuild requested: ${reason}`);
    this.isRebuildRequested = true;
  }

  status(): ExplorerIndexStatus {
    const range = this.store?.range() ?? null;
    return indexStatus({
      range,
      head: this.nodeHead,
      target: this.targetLow(range),
      haltPhase: this.haltPhase,
      isSourceReachable: this.isNodeReachable,
    });
  }

  /**
   * @param range - The time window.
   * @param nowSeconds - The current Unix time.
   * @returns The miner distribution from the index, with its coverage; empty
   *   when there is no index this run.
   */
  minerDistribution(
    range: MinerRange,
    nowSeconds: number,
  ): MinerDistributionResult {
    return buildMinerDistribution(this.store, this.status(), range, nowSeconds);
  }

  /** One indexing step; the background loop calls it repeatedly. */
  async step(): Promise<StepOutcome> {
    if (this.isRebuildRequested) this.rebuild();
    const store = this.store;
    if (store === null || this.haltPhase !== null) return StepOutcome.IDLE;
    const chain = await this.source.chainHead(this.stopController.signal);
    this.nodeHead = chain.head;
    this.isNodeSyncing = chain.isSyncing;
    if (!this.acceptGenesis(store, chain.genesisHash)) return StepOutcome.IDLE;
    recordFinalized(store, chain.finalized);

    const range = store.range();
    if (range === null) return this.seed(store, chain.head);
    if (range.high > chain.head) {
      const fetch = (numbers: readonly number[]) => this.fetch(numbers);
      if (await isSourceBehind(store, chain, range, fetch)) {
        return StepOutcome.IDLE;
      }
      return this.rewind(store, chain.head, range);
    }
    if (range.high < chain.head)
      return this.followTip(store, range, chain.head);
    const [tip] = await this.fetch([range.high]);
    if (tip.hash !== store.blockAt(range.high)?.hash) {
      return this.rewind(store, range.high, range);
    }
    if (range.low > this.targetLow(range)) return this.backfill(store, range);
    return StepOutcome.IDLE;
  }

  private open(): void {
    const opened = openIndex(this.dir, this.options.nowMs());
    this.store = opened.store;
    this.haltPhase = opened.phase;
  }

  /**
   * The lowest block this run indexes down to: genesis in full mode; in light
   * mode the 7-day floor set when the index was seeded, or the current low
   * end of an index without one (a 1.x index is not backfilled from gateways).
   */
  private targetLow(range: BlockRange | null): number {
    if (!this.options.isLightMode || this.store === null) return 0;
    return metaNumber(this.store, MetaKey.LIGHT_FLOOR) ?? range?.low ?? 0;
  }

  private async run(): Promise<void> {
    while (!this.stopController.signal.aborted) {
      const pauseMs = await this.stepSafely();
      try {
        await delay(pauseMs, undefined, { signal: this.stopController.signal });
      } catch {
        return;
      }
    }
  }

  /** @returns How long to wait before the next step. */
  private async stepSafely(): Promise<number> {
    try {
      const outcome = await this.step();
      this.isNodeReachable = true;
      if (outcome === StepOutcome.IDLE) return FOLLOW_INTERVAL_MS;
      return this.isNodeSyncing ? SYNCING_PAUSE_MS : BUSY_PAUSE_MS;
    } catch (err) {
      if (this.stopController.signal.aborted) return 0;
      if (err instanceof BlockSourceError) {
        this.isNodeReachable = false;
        return ERROR_BACKOFF_MS;
      }
      // A store error (a full disk, a locked file) is retried; the rows stay.
      console.error("[explorer-index] Index step failed; retrying:", err);
      return ERROR_BACKOFF_MS;
    }
  }

  private fetch(numbers: readonly number[]): Promise<IndexedBlock[]> {
    return this.source.blocks(numbers, this.stopController.signal);
  }

  private insert(store: BlockStore, blocks: readonly IndexedBlock[]): void {
    store.insert(blocks, this.options.slotOf);
  }

  /** Stops indexing for this run; the rows stay and queries still answer. */
  private halt(reason: string): StepOutcome {
    console.error(
      `[explorer-index] Indexing stopped; the index is kept: ${reason}`,
    );
    this.haltPhase = ExplorerIndexPhase.SOURCE_MISMATCH;
    return StepOutcome.IDLE;
  }

  /** @returns False when the source is on another chain (indexing stops). */
  private acceptGenesis(store: BlockStore, genesisHash: string): boolean {
    const known = store.meta(MetaKey.GENESIS_HASH);
    if (known === null) store.setMeta(MetaKey.GENESIS_HASH, genesisHash);
    if (known === null || known === genesisHash) return true;
    this.halt(`the source has genesis ${genesisHash}, the index ${known}`);
    return false;
  }

  /** Starts an empty index at the head; light mode also fixes its 7-day floor. */
  private async seed(store: BlockStore, head: number): Promise<StepOutcome> {
    if (this.options.isLightMode) {
      const floor = await recentHistoryStart(
        head,
        async (n) => (await this.fetch([n]))[0].timestamp,
      );
      store.setMeta(MetaKey.LIGHT_FLOOR, String(floor));
    }
    this.insert(store, await this.fetch([head]));
    return StepOutcome.BUSY;
  }

  private async followTip(
    store: BlockStore,
    range: BlockRange,
    head: number,
  ): Promise<StepOutcome> {
    const blocks = await this.fetch(
      numbersBetween(range.high + 1, Math.min(head, range.high + BATCH_BLOCKS)),
    );
    const tipHash = store.blockAt(range.high)?.hash;
    if (blocks[0].parentHash !== tipHash) {
      return this.rewind(store, range.high, range);
    }
    if (isChain(blocks)) this.insert(store, blocks);
    return StepOutcome.BUSY;
  }

  private async backfill(
    store: BlockStore,
    range: BlockRange,
  ): Promise<StepOutcome> {
    const target = this.targetLow(range);
    const blocks = await this.fetch(
      numbersBetween(Math.max(target, range.low - BATCH_BLOCKS), range.low - 1),
    );
    const lowest = store.blockAt(range.low);
    if (!isChain(blocks) || blocks.at(-1)?.hash !== lowest?.parentHash) {
      return this.halt(`block ${range.low - 1} does not link to the index`);
    }
    this.insert(store, blocks);
    // Runs in the index worker: queries wait ~0.5 s per 300k blocks, once
    // per backfill; the main thread is not involved.
    if (blocks[0].number === target) store.compact();
    return StepOutcome.BUSY;
  }

  /** Drops every block above the common block; a deeper disagreement stops indexing. */
  private async rewind(
    store: BlockStore,
    start: number,
    range: BlockRange,
  ): Promise<StepOutcome> {
    const common = await findCommonBlock(
      store,
      (numbers) => this.fetch(numbers),
      start,
      range,
    );
    if (common.number === null) {
      return this.halt(
        `no common block with the source from ${start} down to ${common.floor}`,
      );
    }
    store.deleteAbove(common.number);
    return StepOutcome.BUSY;
  }

  /** The user's reset: the one path that deletes the index. */
  private rebuild(): void {
    console.warn("[explorer-index] Deleting the index for a rebuild");
    this.store?.close();
    rmSync(this.dir, { recursive: true, force: true });
    this.isRebuildRequested = false;
    this.open();
  }
}
