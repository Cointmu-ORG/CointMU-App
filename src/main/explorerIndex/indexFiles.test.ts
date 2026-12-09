import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExplorerIndexPhase } from "../../bridge/types";
import { buildChain } from "./blockIndex.fixtures";
import { BlockStore, DB_FILE_NAME } from "./blockStore";
import { BACKUP_FILE_NAME } from "./blockStoreSchema";
import { adoptLegacyIndexDir, openIndex, type OpenedIndex } from "./indexFiles";

const V1_FIXTURE = join(__dirname, "fixtures", "blocks-v1.sqlite");
const NOW_MS = 1_800_000_000_000;
const GARBAGE = "not a database ".repeat(100);

let dir: string;
let dbPath: string;
let opened: OpenedIndex | null;

const open = (): OpenedIndex => {
  opened = openIndex(dir, NOW_MS);
  return opened;
};

const rangeOf = (result: OpenedIndex): unknown => result.store?.range() ?? null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "index-files-"));
  dbPath = join(dir, DB_FILE_NAME);
  opened = null;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  opened?.store?.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("openIndex never deletes", () => {
  it("sets an unreadable file aside, byte for byte, and starts a new index", () => {
    writeFileSync(dbPath, GARBAGE);

    const result = open();

    expect(result.phase).toBeNull();
    expect(rangeOf(result)).toBeNull();
    expect(
      readFileSync(join(dir, `${DB_FILE_NAME}.broken-${NOW_MS}`), "utf8"),
    ).toBe(GARBAGE);
  });

  it("restores the newest backup over an unreadable file", () => {
    copyFileSync(V1_FIXTURE, join(dir, BACKUP_FILE_NAME));
    writeFileSync(dbPath, GARBAGE);

    const result = open();

    expect(result.phase).toBeNull();
    expect(rangeOf(result)).toEqual({ low: 0, high: 299 });
    expect(existsSync(join(dir, BACKUP_FILE_NAME))).toBe(true);
  });

  it("sets a broken backup copy aside too, under a second name", () => {
    writeFileSync(join(dir, BACKUP_FILE_NAME), "broken backup ".repeat(100));
    writeFileSync(dbPath, GARBAGE);

    const result = open();

    expect(rangeOf(result)).toBeNull();
    expect(
      readdirSync(dir)
        .filter((name) => name.includes(".broken-"))
        .sort(),
    ).toEqual([
      `${DB_FILE_NAME}.broken-${NOW_MS}`,
      `${DB_FILE_NAME}.broken-${NOW_MS}-1`,
    ]);
  });

  it("sets a current-version file with a gap aside", () => {
    const store = BlockStore.open(dir);
    const chain = buildChain({ length: 10, headTime: 1_800_000_000 });
    store.insert([chain[2], chain[3], chain[7]]);
    store.close();

    const result = open();

    expect(rangeOf(result)).toBeNull();
    expect(existsSync(join(dir, `${DB_FILE_NAME}.broken-${NOW_MS}`))).toBe(
      true,
    );
  });

  it("answers newer-index and leaves the file as it is", () => {
    const db = new DatabaseSync(dbPath);
    db.exec("PRAGMA user_version = 3");
    db.close();
    const original = readFileSync(dbPath);

    const result = open();

    expect(result).toEqual({
      store: null,
      phase: ExplorerIndexPhase.NEWER_INDEX,
    });
    expect(readFileSync(dbPath).equals(original)).toBe(true);
  });

  it("restores the v1 file when the check after the migration fails", () => {
    copyFileSync(V1_FIXTURE, dbPath);
    const db = new DatabaseSync(dbPath);
    db.exec("DELETE FROM blocks WHERE number = 150");
    db.close();

    const result = open();

    // The restored file is the VACUUM INTO backup: the same v1 rows, not the same bytes.
    const restored = new DatabaseSync(dbPath, { readOnly: true });
    const state = {
      version: (
        restored.prepare("PRAGMA user_version").get() as {
          user_version: number;
        }
      ).user_version,
      blocks: (
        restored.prepare("SELECT COUNT(*) AS n FROM blocks").get() as {
          n: number;
        }
      ).n,
    };
    restored.close();
    expect(result).toEqual({
      store: null,
      phase: ExplorerIndexPhase.MIGRATION_FAILED,
    });
    expect(state).toEqual({ version: 1, blocks: 299 });
    expect(existsSync(join(dir, `${DB_FILE_NAME}.broken-${NOW_MS}`))).toBe(
      true,
    );
  });

  it("answers migration-failed and keeps v1 when the backup cannot be taken", () => {
    copyFileSync(V1_FIXTURE, dbPath);
    mkdirSync(join(dir, BACKUP_FILE_NAME));
    const original = readFileSync(dbPath);

    const result = open();

    expect(result.phase).toBe(ExplorerIndexPhase.MIGRATION_FAILED);
    expect(readFileSync(dbPath).equals(original)).toBe(true);
  });

  it("keeps the backup after the migrating start and deletes it after the next one", () => {
    copyFileSync(V1_FIXTURE, dbPath);

    open().store?.close();
    expect(existsSync(join(dir, BACKUP_FILE_NAME))).toBe(true);

    const second = open();

    expect(rangeOf(second)).toEqual({ low: 0, high: 299 });
    expect(existsSync(join(dir, BACKUP_FILE_NAME))).toBe(false);
  });
});

describe("adoptLegacyIndexDir", () => {
  const makeDir = (name: string, content: string): void => {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, DB_FILE_NAME), content);
  };
  const contentOf = (name: string): string =>
    readFileSync(join(dir, name, DB_FILE_NAME), "utf8");

  it("renames the 1.x folder 1912 to mainnet", () => {
    makeDir("1912", "1.x");

    const target = adoptLegacyIndexDir(dir, "mainnet", ["1912", "1912"]);

    expect(target).toBe(join(dir, "mainnet"));
    expect(contentOf("mainnet")).toBe("1.x");
    expect(existsSync(join(dir, "1912"))).toBe(false);
  });

  it("renames the first candidate and leaves the others in a devnet folder", () => {
    makeDir("19129", "dev run");
    makeDir("1912", "#180 session");

    adoptLegacyIndexDir(dir, "devnet", ["19129", "1912"]);

    expect(contentOf("devnet")).toBe("dev run");
    expect(contentOf("1912")).toBe("#180 session");
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it("keeps both when the profile folder exists, and reports it once", () => {
    makeDir("mainnet", "2.0");
    makeDir("1912", "1.x");

    adoptLegacyIndexDir(dir, "mainnet", ["1912"]);

    expect(contentOf("mainnet")).toBe("2.0");
    expect(contentOf("1912")).toBe("1.x");
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it("changes nothing on a new install", () => {
    expect(adoptLegacyIndexDir(dir, "mainnet", ["1912"])).toBe(
      join(dir, "mainnet"),
    );
    expect(readdirSync(dir)).toEqual([]);
  });
});
