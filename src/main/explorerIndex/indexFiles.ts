import {
  copyFileSync,
  existsSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { ExplorerIndexPhase } from "../../bridge/types";
import { BlockStore, DB_FILE_NAME } from "./blockStore";
import { MigrationError, NewerIndexError } from "./blockStoreSchema";

// SQLite's companion files move with the database, so a stale WAL is never
// replayed into another file. (Closing a connection on a file it cannot read
// already removes its WAL and SHM: without a readable main file a WAL cannot
// be replayed, so nothing recoverable goes.)
const COMPANION_SUFFIXES = ["", "-wal", "-shm"] as const;
const BACKUP_PATTERN = /^blocks\.v(\d+)\.backup\.sqlite$/;
const BROKEN_SUFFIX = ".broken-";

/** The open index, or why there is none this run (design 4.1, 4.3). */
export type OpenedIndex =
  | { readonly store: BlockStore; readonly phase: null }
  | {
      readonly store: null;
      readonly phase:
        | typeof ExplorerIndexPhase.NEWER_INDEX
        | typeof ExplorerIndexPhase.MIGRATION_FAILED;
    };

type Attempt =
  | { readonly isBroken: false; readonly opened: OpenedIndex }
  | { readonly isBroken: true };

/** @returns A name next to `path` that does not exist yet. */
function freeBrokenName(path: string, nowMs: number): string {
  let name = `${path}${BROKEN_SUFFIX}${nowMs}`;
  for (let n = 1; existsSync(name); n++) {
    name = `${path}${BROKEN_SUFFIX}${nowMs}-${n}`;
  }
  return name;
}

/**
 * Renames blocks.sqlite and its WAL and SHM files to
 * `<name>.broken-<nowMs>`. Never deletes.
 * @param dir - The index directory.
 * @param nowMs - The time in the new names.
 */
export function setAsideBroken(dir: string, nowMs: number): void {
  for (const suffix of COMPANION_SUFFIXES) {
    const path = join(dir, DB_FILE_NAME + suffix);
    if (existsSync(path)) renameSync(path, freeBrokenName(path, nowMs));
  }
}

function backupNames(dir: string): string[] {
  return readdirSync(dir).filter((name) => BACKUP_PATTERN.test(name));
}

/**
 * Copies the newest backup (highest schema version) to blocks.sqlite. The
 * backup itself stays.
 * @returns False when there is no backup.
 */
export function restoreNewestBackup(dir: string): boolean {
  const versionOf = (name: string): number =>
    Number(BACKUP_PATTERN.exec(name)?.[1]);
  const newest = backupNames(dir).sort(
    (a, b) => versionOf(b) - versionOf(a),
  )[0];
  if (newest === undefined) return false;
  copyFileSync(join(dir, newest), join(dir, DB_FILE_NAME));
  console.warn(`[explorer-index] Restored the index from ${newest}`);
  return true;
}

/** Deletes the migration backups: called on a good start after the migrating one. */
export function deleteBackups(dir: string): void {
  for (const name of backupNames(dir)) rmSync(join(dir, name));
}

function tryOpen(dir: string, nowMs: number): Attempt {
  try {
    const store = BlockStore.open(dir);
    if (!store.wasMigrated) deleteBackups(dir);
    return { isBroken: false, opened: { store, phase: null } };
  } catch (err) {
    if (err instanceof NewerIndexError) {
      console.warn(
        "[explorer-index] Made by a newer CointMU; kept as it is:",
        err.message,
      );
      const phase = ExplorerIndexPhase.NEWER_INDEX;
      return { isBroken: false, opened: { store: null, phase } };
    }
    if (err instanceof MigrationError) {
      console.error(
        "[explorer-index] Migration failed; indexing stops:",
        err.message,
      );
      if (err.isCommitted) {
        setAsideBroken(dir, nowMs);
        restoreNewestBackup(dir);
      }
      const phase = ExplorerIndexPhase.MIGRATION_FAILED;
      return { isBroken: false, opened: { store: null, phase } };
    }
    console.warn("[explorer-index] Index unreadable; setting it aside:", err);
    return { isBroken: true };
  }
}

/**
 * Opens the index without ever deleting it (design 4.1): an unreadable file
 * is renamed aside and the newest backup restored, else a new index starts; a
 * newer schema or a failed migration leaves the files and answers a phase.
 * @param dir - The index directory.
 * @param nowMs - The time for the names of files set aside.
 * @returns The open store, or the phase that explains why there is none.
 */
export function openIndex(dir: string, nowMs: number): OpenedIndex {
  const first = tryOpen(dir, nowMs);
  if (!first.isBroken) return first.opened;
  setAsideBroken(dir, nowMs);
  if (restoreNewestBackup(dir)) {
    const restored = tryOpen(dir, nowMs);
    if (!restored.isBroken) return restored.opened;
    setAsideBroken(dir, nowMs);
  }
  return { store: BlockStore.open(dir), phase: null };
}

/**
 * Renames a 1.x index folder named after the chain ID to the profile name
 * (design 4.2), before the worker opens anything. When the profile folder
 * exists, or for every further candidate, the old folder stays and is
 * reported.
 * @param indexRoot - <userData>/explorer-index.
 * @param profileId - The active profile: mainnet or devnet.
 * @param legacyNames - Old folder names, the preferred first.
 * @returns The profile's index directory.
 */
export function adoptLegacyIndexDir(
  indexRoot: string,
  profileId: string,
  legacyNames: readonly string[],
): string {
  const target = join(indexRoot, profileId);
  let found = [...new Set(legacyNames)].filter(
    (name) => name !== profileId && existsSync(join(indexRoot, name)),
  );
  if (!existsSync(target) && found.length > 0) {
    renameSync(join(indexRoot, found[0]), target);
    console.log(
      `[explorer-index] Renamed explorer-index/${found[0]} to ${profileId}`,
    );
    found = found.slice(1);
  }
  for (const name of found) {
    console.warn(
      `[explorer-index] explorer-index/${name} is left as it is; this profile uses explorer-index/${profileId}`,
    );
  }
  return target;
}
