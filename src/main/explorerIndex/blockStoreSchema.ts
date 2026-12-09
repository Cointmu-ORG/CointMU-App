import { rmSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";

/** Schema version 2 (design 4.3): PoS fields on top of the 1.x schema. */
export const SCHEMA_VERSION = 2;
/** The consistent v1 copy taken before the v2 migration (design 4.3, step 1). */
export const BACKUP_FILE_NAME = "blocks.v1.backup.sqlite";
const SECONDS_PER_DAY = 86_400;

/** The index was written by a newer CointMU: it is left untouched. */
export class NewerIndexError extends Error {
  override readonly name = "NewerIndexError";
}

/** The v1 to v2 migration did not complete; see isCommitted for the file state. */
export class MigrationError extends Error {
  override readonly name = "MigrationError";

  /**
   * @param message - What failed.
   * @param isCommitted - True when the file is already at version 2 (the
   *   check after the commit failed); false when it is still version 1.
   */
  constructor(
    message: string,
    readonly isCommitted: boolean,
  ) {
    super(message);
  }
}

// The 1.x schema, unchanged. miner_days is kept by triggers in the same
// transaction as blocks, so the per-day counts never drift from the rows.
// Genesis (block 0) is not mined.
// Table names kept in 2.0 (#211): after the merge the header's coinbase is the
// fee recipient, which the UI already says (#185); a rename waits for a later
// schema version.
const V1_SQL = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS miners (id INTEGER PRIMARY KEY, address TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS blocks (
  number INTEGER PRIMARY KEY,
  hash BLOB NOT NULL,
  parent_hash BLOB NOT NULL,
  timestamp INTEGER NOT NULL,
  miner_id INTEGER NOT NULL REFERENCES miners (id)
);
CREATE TABLE IF NOT EXISTS miner_days (
  day INTEGER NOT NULL,
  miner_id INTEGER NOT NULL,
  blocks INTEGER NOT NULL,
  PRIMARY KEY (day, miner_id)
) WITHOUT ROWID;
CREATE TRIGGER IF NOT EXISTS blocks_count_insert AFTER INSERT ON blocks WHEN NEW.number > 0 BEGIN
  INSERT INTO miner_days VALUES (NEW.timestamp / ${SECONDS_PER_DAY}, NEW.miner_id, 1)
  ON CONFLICT DO UPDATE SET blocks = blocks + 1;
END;
CREATE TRIGGER IF NOT EXISTS blocks_count_delete AFTER DELETE ON blocks WHEN OLD.number > 0 BEGIN
  UPDATE miner_days SET blocks = blocks - 1
  WHERE day = OLD.timestamp / ${SECONDS_PER_DAY} AND miner_id = OLD.miner_id;
END;
`;

// No IF NOT EXISTS: these run once, inside the migration transaction.
const V2_SQL = `
ALTER TABLE blocks ADD COLUMN slot INTEGER NULL;
ALTER TABLE blocks ADD COLUMN difficulty TEXT NULL;
ALTER TABLE blocks ADD COLUMN nonce BLOB NULL;
CREATE TABLE withdrawals (
  block_number INTEGER NOT NULL,
  idx INTEGER NOT NULL,
  validator_index INTEGER NOT NULL,
  address BLOB NOT NULL,
  amount_gwei INTEGER NOT NULL,
  PRIMARY KEY (block_number, idx)
) WITHOUT ROWID;
CREATE TRIGGER blocks_withdrawals_delete AFTER DELETE ON blocks BEGIN
  DELETE FROM withdrawals WHERE block_number = OLD.number;
END;
`;

/**
 * The first PoS block between two heights: difficulty 0 after a PoW parent (a
 * 1.x row, NULL, was PoW), or block 0 of a chain that is PoS from genesis.
 */
export const MERGE_BLOCK_SQL = `SELECT b.number AS number FROM blocks b
  LEFT JOIN blocks p ON p.number = b.number - 1
  WHERE b.number BETWEEN ? AND ? AND b.difficulty = '0'
    AND ((p.number IS NULL AND b.number = 0)
      OR (p.number IS NOT NULL AND (p.difficulty IS NULL OR p.difficulty <> '0')))
  ORDER BY b.number LIMIT 1`;

/** @returns The file's PRAGMA user_version; 0 for a new file. */
export function schemaVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  return row.user_version;
}

function inImmediateTransaction(db: DatabaseSync, sql: string): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(sql);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Creates the version 2 schema in a new (version 0) file. */
export function createSchema(db: DatabaseSync): void {
  inImmediateTransaction(db, V1_SQL + V2_SQL);
}

/**
 * Copies the v1 file with VACUUM INTO. A backup that already exists was left
 * by an attempt that crashed before its commit: the file is still version 1
 * and consistent, so a fresh copy replaces it (VACUUM INTO refuses to
 * overwrite).
 */
function takeBackup(db: DatabaseSync, backupPath: string): void {
  try {
    rmSync(backupPath, { force: true });
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    db.prepare("VACUUM INTO ?").run(backupPath);
  } catch (err) {
    throw new MigrationError(
      `backup to ${backupPath} failed: ${(err as Error).message}`,
      false,
    );
  }
}

/**
 * Migrates a version 1 index to version 2 (design 4.3, steps 1 and 2): a
 * backup first, then every change and the version in one transaction, so an
 * error or a crash leaves version 1 and the next start runs it again.
 * @param db - The open version 1 database.
 * @param backupPath - Where the v1 copy goes.
 * @throws {MigrationError} When the backup or the transaction fails; the
 *   file is still version 1.
 */
export function migrateToV2(db: DatabaseSync, backupPath: string): void {
  takeBackup(db, backupPath);
  try {
    inImmediateTransaction(db, V2_SQL);
  } catch (err) {
    throw new MigrationError(
      `migration to version ${SCHEMA_VERSION} rolled back: ${(err as Error).message}`,
      false,
    );
  }
}
