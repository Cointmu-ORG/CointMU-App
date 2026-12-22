import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SlashingExportDeps } from "./slashingExport";
import { importSlashingHistory, SlashingImportError } from "./slashingImport";

const PUBKEY = `0x${"ab".repeat(48)}`;
const ROOT = `0x${"4c".repeat(32)}`;
const FILE = JSON.stringify({
  metadata: { interchange_format_version: "5", genesis_validators_root: ROOT },
  data: [
    {
      pubkey: PUBKEY,
      signed_blocks: [{ slot: "81952" }],
      signed_attestations: [{ source_epoch: "2290", target_epoch: "3007" }],
    },
  ],
});

describe("importSlashingHistory", () => {
  let nodeRoot: string;
  let calls: string[][];
  /** What the fake Nimbus database holds after an import. */
  let stored: string | null;
  /** The fake Nimbus drops what it imports (exit 0 all the same, as measured). */
  let isDropping: boolean;

  const deps = (): SlashingExportDeps => ({
    nodeRoot,
    networkDir: "/net",
    genesisValidatorsRoot: ROOT,
    runNimbus: async (args) => {
      calls.push([...args]);
      const validators = join(nodeRoot, "nimbus", "validators");
      if (args[1] === "import") {
        await mkdir(validators, { recursive: true });
        await writeFile(join(validators, "slashing_protection.sqlite3"), "");
        stored = isDropping ? null : await readFile(args.at(-1) ?? "", "utf8");
        return;
      }
      const empty = JSON.stringify({
        metadata: JSON.parse(FILE).metadata,
        data: [],
      });
      await writeFile(args.at(-1) ?? "", stored ?? empty);
    },
  });

  beforeEach(async () => {
    nodeRoot = await mkdtemp(join(tmpdir(), "slashing-import-"));
    calls = [];
    stored = null;
    isDropping = false;
  });
  afterEach(() => rm(nodeRoot, { recursive: true, force: true }));

  it("imports into the Nimbus data dir and checks it by an export", async () => {
    await importSlashingHistory(deps(), PUBKEY, FILE);

    expect(calls.map((args) => args.slice(0, 4))).toEqual([
      [
        "slashingdb",
        "import",
        "--network=/net",
        `--data-dir=${join(nodeRoot, "nimbus")}`,
      ],
      [
        "slashingdb",
        "export",
        "--network=/net",
        `--data-dir=${join(nodeRoot, "nimbus")}`,
      ],
    ]);
    // The temporary copy of the file is gone.
    expect((await readdir(nodeRoot)).sort()).toEqual(["nimbus"]);
  });

  it("throws when Nimbus exits 0 but does not hold the history", async () => {
    isDropping = true;

    await expect(importSlashingHistory(deps(), PUBKEY, FILE)).rejects.toThrow(
      SlashingImportError,
    );
  });

  it("refuses a file of another key before it runs Nimbus", async () => {
    const other = FILE.replaceAll("ab", "cd");

    await expect(
      importSlashingHistory(deps(), PUBKEY, other),
    ).rejects.toMatchObject({ code: "INVALID_SLASHING_FILE" });
    expect(calls).toEqual([]);
  });
});
