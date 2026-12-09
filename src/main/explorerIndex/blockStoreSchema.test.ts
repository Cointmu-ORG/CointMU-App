import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BlockStore, DB_FILE_NAME } from "./blockStore";
import {
  BACKUP_FILE_NAME,
  MigrationError,
  NewerIndexError,
  SCHEMA_VERSION,
} from "./blockStoreSchema";

// Blocks 0-299 of a real 1.x mainnet index (schema v1, made by 1.x code).
const V1_FIXTURE = join(__dirname, "fixtures", "blocks-v1.sqlite");
const V1_BLOCKS = 300;

let dir: string;
let dbPath: string;

/** Reads a table's rows in a stable order, without the v2 columns. */
function v1Rows(path: string): Record<string, unknown[]> {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      blocks: db
        .prepare(
          "SELECT number, hash, parent_hash, timestamp, miner_id FROM blocks ORDER BY number",
        )
        .all(),
      miners: db.prepare("SELECT * FROM miners ORDER BY id").all(),
      minerDays: db
        .prepare("SELECT * FROM miner_days ORDER BY day, miner_id")
        .all(),
      meta: db.prepare("SELECT * FROM meta ORDER BY key").all(),
    };
  } finally {
    db.close();
  }
}

function read<T>(path: string, sql: string): T {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare(sql).all() as T;
  } finally {
    db.close();
  }
}

const versionOf = (path: string): number =>
  read<{ user_version: number }[]>(path, "PRAGMA user_version")[0].user_version;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "block-store-schema-"));
  dbPath = join(dir, DB_FILE_NAME);
  copyFileSync(V1_FIXTURE, dbPath);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the v1 to v2 migration on a real 1.x index", () => {
  it("keeps every v1 row deep-equal and adds empty v2 fields", () => {
    const before = v1Rows(dbPath);
    expect(versionOf(dbPath)).toBe(1);
    expect(before.blocks).toHaveLength(V1_BLOCKS);

    const store = BlockStore.open(dir);
    store.close();

    expect(store.wasMigrated).toBe(true);
    expect(versionOf(dbPath)).toBe(SCHEMA_VERSION);
    expect(v1Rows(dbPath)).toEqual(before);
    expect(
      read<{ n: number }[]>(
        dbPath,
        "SELECT COUNT(*) AS n FROM blocks WHERE slot IS NOT NULL OR difficulty IS NOT NULL OR nonce IS NOT NULL",
      )[0].n,
    ).toBe(0);
    expect(read<unknown[]>(dbPath, "SELECT * FROM withdrawals")).toEqual([]);
  });

  it("keeps a v1 backup equal to the original file's rows", () => {
    const before = v1Rows(dbPath);

    BlockStore.open(dir).close();

    const backup = join(dir, BACKUP_FILE_NAME);
    expect(versionOf(backup)).toBe(1);
    expect(v1Rows(backup)).toEqual(before);
  });

  it("does nothing on the next open", () => {
    BlockStore.open(dir).close();
    const migrated = readFileSync(dbPath);

    const store = BlockStore.open(dir);
    store.close();

    expect(store.wasMigrated).toBe(false);
    expect(readFileSync(dbPath).equals(migrated)).toBe(true);
  });

  it("rolls back to v1 and keeps the backup when a statement fails", () => {
    // A table the migration creates already exists: CREATE TABLE throws mid-way.
    const db = new DatabaseSync(dbPath);
    db.exec("CREATE TABLE withdrawals (x)");
    db.close();
    const before = v1Rows(dbPath);

    expect(() => BlockStore.open(dir)).toThrow(MigrationError);

    expect(versionOf(dbPath)).toBe(1);
    expect(
      read<{ name: string }[]>(dbPath, "PRAGMA table_info(blocks)").map(
        (column) => column.name,
      ),
    ).not.toContain("slot");
    expect(v1Rows(dbPath)).toEqual(before);
    expect(existsSync(join(dir, BACKUP_FILE_NAME))).toBe(true);
  });

  it("stops before any change when the backup cannot be written", () => {
    mkdirSync(join(dir, BACKUP_FILE_NAME));
    const original = readFileSync(dbPath);

    let thrown: unknown;
    try {
      BlockStore.open(dir);
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(MigrationError);
    expect((thrown as MigrationError).isCommitted).toBe(false);
    expect(readFileSync(dbPath).equals(original)).toBe(true);
  });

  it("retakes a backup a crashed attempt left behind", () => {
    writeFileSync(join(dir, BACKUP_FILE_NAME), "half a backup");
    const before = v1Rows(dbPath);

    BlockStore.open(dir).close();

    expect(v1Rows(join(dir, BACKUP_FILE_NAME))).toEqual(before);
  });

  it("reports a gap found after the commit as a committed migration error", () => {
    const db = new DatabaseSync(dbPath);
    db.exec("DELETE FROM blocks WHERE number = 150");
    db.close();

    let thrown: unknown;
    try {
      BlockStore.open(dir);
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(MigrationError);
    expect((thrown as MigrationError).isCommitted).toBe(true);
  });

  it("leaves a file a newer CointMU wrote untouched", () => {
    const db = new DatabaseSync(dbPath);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    db.close();
    const original = readFileSync(dbPath);

    expect(() => BlockStore.open(dir)).toThrow(NewerIndexError);
    expect(readFileSync(dbPath).equals(original)).toBe(true);
  });
});

// docs/node-architecture-2.0.md 4.3 marked both UNVERIFIED until phase 6.
describe("SQLite behavior the migration relies on (node:sqlite)", () => {
  it("rolls PRAGMA user_version back with the transaction", () => {
    const db = new DatabaseSync(dbPath);
    db.exec("BEGIN IMMEDIATE");
    db.exec("ALTER TABLE blocks ADD COLUMN probe INTEGER NULL");
    db.exec("PRAGMA user_version = 9");
    db.exec("ROLLBACK");

    expect(
      (db.prepare("PRAGMA user_version").get() as { user_version: number })
        .user_version,
    ).toBe(1);
    db.close();
  });

  it("makes a readable copy with VACUUM INTO", () => {
    const db = new DatabaseSync(dbPath);
    const copy = join(dir, "copy.sqlite");
    db.prepare("VACUUM INTO ?").run(copy);
    db.close();

    expect(v1Rows(copy)).toEqual(v1Rows(dbPath));
  });
});
