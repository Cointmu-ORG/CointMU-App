import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import {
  BACKUP_FILE_NAME,
  createSchema,
  MERGE_BLOCK_SQL,
  MigrationError,
  migrateToV2,
  NewerIndexError,
  SCHEMA_VERSION,
  schemaVersion,
} from "./blockStoreSchema";
import { MetaKey, type BlockRange, type IndexedBlock } from "./indexedBlock";
import { MinerCounts } from "./minerCounts";

export const DB_FILE_NAME = "blocks.sqlite";
const HEX_PREFIX = "0x";
// Two scalar subqueries: SQLite only answers MIN or MAX from the primary key
// when the statement has one of them; "SELECT MIN(x), MAX(x)" scans the table.
export const RANGE_SQL =
  "SELECT (SELECT MIN(number) FROM blocks) AS low, (SELECT MAX(number) FROM blocks) AS high";

/** Thrown when the database opens but breaks an index invariant. */
export class BlockStoreInvalidError extends Error {
  override readonly name = "BlockStoreInvalidError";
}

const toBytes = (hex: string): Uint8Array =>
  Buffer.from(hex.slice(HEX_PREFIX.length), "hex");
const toBytesOrNull = (hex: string | null): Uint8Array | null =>
  hex === null ? null : toBytes(hex);
const toHex = (bytes: Uint8Array): string =>
  HEX_PREFIX + Buffer.from(bytes).toString("hex");

/**
 * SQLite storage for the explorer block index (node:sqlite, no native module).
 * Holds one contiguous range of blocks plus per-day block counts per miner.
 * Every method is synchronous and runs on the main thread; each query is a
 * handful of primary-key lookups or a scan of the small per-day table.
 */
export class BlockStore {
  private readonly minerIds = new Map<string, number>();
  private readonly statements: {
    readonly insertBlock: StatementSync;
    readonly insertWithdrawal: StatementSync;
    readonly insertMiner: StatementSync;
    readonly minerId: StatementSync;
    readonly blockAt: StatementSync;
    readonly range: StatementSync;
  };
  private readonly minerCounts: MinerCounts;

  /**
   * @param db - The open database at the current schema version.
   * @param wasMigrated - True when this open migrated it from version 1.
   */
  private constructor(
    private readonly db: DatabaseSync,
    readonly wasMigrated: boolean,
  ) {
    this.statements = {
      insertBlock: db.prepare(
        `INSERT INTO blocks (number, hash, parent_hash, timestamp, miner_id, slot, difficulty, nonce)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ),
      insertWithdrawal: db.prepare(
        "INSERT INTO withdrawals VALUES (?, ?, ?, ?, ?)",
      ),
      insertMiner: db.prepare(
        "INSERT INTO miners (address) VALUES (?) ON CONFLICT DO NOTHING",
      ),
      minerId: db.prepare("SELECT id FROM miners WHERE address = ?"),
      blockAt: db.prepare(
        "SELECT number, hash, parent_hash, timestamp FROM blocks WHERE number = ?",
      ),
      range: db.prepare(RANGE_SQL),
    };
    this.minerCounts = new MinerCounts(db, {
      range: () => this.range(),
      timestampAt: (number) => this.blockAt(number)?.timestamp ?? null,
    });
  }

  /**
   * Opens (or creates) the index in a directory, migrates a version 1 file
   * (design 4.3) and checks that the stored blocks form one contiguous range.
   * @param dir - The index directory, created when missing.
   * @returns The open store.
   * @throws {NewerIndexError} When a newer CointMU wrote the file; it is not written.
   * @throws {MigrationError} When the migration or the check after it failed.
   * @throws {BlockStoreInvalidError} On a gap in a current-version file.
   * @throws The node:sqlite error when the file is not a usable database.
   */
  static open(dir: string): BlockStore {
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(join(dir, DB_FILE_NAME));
    try {
      return BlockStore.prepareOpened(db, join(dir, BACKUP_FILE_NAME));
    } catch (err) {
      db.close();
      throw err;
    }
  }

  private static prepareOpened(
    db: DatabaseSync,
    backupPath: string,
  ): BlockStore {
    // Read before any PRAGMA that could write: a newer file stays untouched.
    const version = schemaVersion(db);
    if (version > SCHEMA_VERSION) {
      throw new NewerIndexError(`schema version ${version}`);
    }
    const isMigrating = version !== 0 && version < SCHEMA_VERSION;
    if (version === 0) createSchema(db);
    // Before the journal mode switch: a failed backup leaves the file as it was.
    if (isMigrating) migrateToV2(db, backupPath);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    const store = new BlockStore(db, isMigrating);
    try {
      store.assertContiguous();
    } catch (err) {
      if (!isMigrating) throw err;
      throw new MigrationError(
        `check after the migration failed: ${(err as Error).message}`,
        true,
      );
    }
    return store;
  }

  private assertContiguous(): void {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS n, MIN(number) AS low, MAX(number) AS high FROM blocks",
      )
      .get() as { n: number; low: number | null; high: number | null };
    if (
      row.low !== null &&
      row.high !== null &&
      row.n !== row.high - row.low + 1
    ) {
      throw new BlockStoreInvalidError(
        `${row.n} blocks between ${row.low} and ${row.high}`,
      );
    }
  }

  /** Checkpoints the WAL into the database file, then closes it. */
  close(): void {
    try {
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      this.db.close();
    }
  }

  /** @returns The indexed range, or null when the index is empty. */
  range(): BlockRange | null {
    const row = this.statements.range.get() as {
      low: number | null;
      high: number | null;
    };
    return row.low === null || row.high === null
      ? null
      : { low: row.low, high: row.high };
  }

  /** @returns The block hash, parent hash and timestamp at a height, or null when not indexed. */
  blockAt(
    number: number,
  ): { hash: string; parentHash: string; timestamp: number } | null {
    const row = this.statements.blockAt.get(number) as
      | { hash: Uint8Array; parent_hash: Uint8Array; timestamp: number }
      | undefined;
    if (row === undefined) return null;
    return {
      hash: toHex(row.hash),
      parentHash: toHex(row.parent_hash),
      timestamp: row.timestamp,
    };
  }

  /** @returns A meta value, or null when it was never set. */
  meta(key: MetaKey): string | null {
    const row = this.db
      .prepare("SELECT value FROM meta WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setMeta(key: MetaKey, value: string): void {
    this.db
      .prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)")
      .run(key, value);
  }

  /**
   * Inserts blocks and their withdrawals in one transaction, and records the
   * merge block the first time the batch reaches it. The caller keeps the
   * range contiguous.
   * @param blocks - The blocks to add.
   * @param slotOf - The beacon slot of a block, or null when not known.
   */
  insert(
    blocks: readonly IndexedBlock[],
    slotOf: (block: IndexedBlock) => number | null = () => null,
  ): void {
    if (blocks.length === 0) return;
    this.inTransaction(() => {
      for (const block of blocks) this.insertOne(block, slotOf(block));
      this.recordMergeBlock(blocks);
    });
  }

  private insertOne(block: IndexedBlock, slot: number | null): void {
    this.statements.insertBlock.run(
      block.number,
      toBytes(block.hash),
      toBytes(block.parentHash),
      block.timestamp,
      this.minerIdOf(block.miner),
      slot,
      block.difficulty,
      toBytesOrNull(block.nonce),
    );
    for (const withdrawal of block.withdrawals) {
      this.statements.insertWithdrawal.run(
        block.number,
        withdrawal.index,
        withdrawal.validatorIndex,
        toBytes(withdrawal.address),
        withdrawal.amountGwei,
      );
    }
  }

  private recordMergeBlock(blocks: readonly IndexedBlock[]): void {
    if (this.meta(MetaKey.MERGE_BLOCK) !== null) return;
    const numbers = blocks.map((block) => block.number);
    // One above the batch too: a backfill batch can sit below the first PoS row.
    const row = this.db
      .prepare(MERGE_BLOCK_SQL)
      .get(Math.min(...numbers), Math.max(...numbers) + 1) as
      { number: number } | undefined;
    if (row !== undefined)
      this.setMeta(MetaKey.MERGE_BLOCK, String(row.number));
  }

  /**
   * Rewrites the database densely. The backfill inserts below the lowest
   * block, which leaves B-tree pages about half full (~160 instead of ~80
   * bytes per block); one VACUUM after the backfill halves the file.
   */
  compact(): void {
    this.db.exec("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
  }

  /** Removes every block above a height (reorg rollback). */
  deleteAbove(number: number): void {
    this.inTransaction(() => {
      this.db.prepare("DELETE FROM blocks WHERE number > ?").run(number);
      this.db.exec("DELETE FROM miner_days WHERE blocks <= 0");
    });
  }

  /**
   * @param since - Unix seconds; 0 for all time.
   * @returns Blocks per lowercase miner address at or after `since`, genesis excluded.
   */
  countByMiner(since: number): Map<string, number> {
    return this.minerCounts.countByMiner(since);
  }

  private minerIdOf(address: string): number {
    const cached = this.minerIds.get(address);
    if (cached !== undefined) return cached;
    this.statements.insertMiner.run(address);
    const { id } = this.statements.minerId.get(address) as { id: number };
    this.minerIds.set(address, id);
    return id;
  }

  private inTransaction(work: () => void): void {
    this.db.exec("BEGIN");
    try {
      work();
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      // A rolled-back miner insert would leave a dangling cached id.
      this.minerIds.clear();
      throw err;
    }
  }
}
