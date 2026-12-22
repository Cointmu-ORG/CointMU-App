import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IKeystore } from "@chainsafe/bls-keystore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KeyOrigin,
  PasswordStorage,
  SlashingProtection,
} from "../../bridge/validator-keys";
import { writeHeldKeystore } from "./keyFiles";
import type { ValidatorKeyRecord } from "./keyRecord";
import {
  readSlashingProtection,
  type SlashingExportDeps,
} from "./slashingExport";
import { exportableInterchange } from "./slashingInterchange";

const PUBKEY_HEX = "ab".repeat(48);
const PUBKEY = `0x${PUBKEY_HEX}`;
const ROOT = `0x${"4c".repeat(32)}`;
const CREATED_AT_MS = 1_800_000_000_000;
const CREATED: ValidatorKeyRecord = {
  pubkey: PUBKEY,
  origin: KeyOrigin.CREATED,
  createdAtMs: CREATED_AT_MS,
  slashingProtection: SlashingProtection.NEW_KEY,
  signingNotBeforeEpoch: null,
  passwordStorage: PasswordStorage.FILE,
  encryptedPassword: null,
};
const EMPTY = exportableInterchange(null, {
  pubkey: PUBKEY,
  genesisValidatorsRoot: ROOT,
});
const SIGNED = JSON.stringify({
  metadata: {
    interchange_format_version: "5",
    genesis_validators_root: ROOT,
  },
  data: [
    {
      pubkey: PUBKEY,
      signed_blocks: [{ slot: "7" }],
      signed_attestations: [],
    },
  ],
});

describe("readSlashingProtection", () => {
  let root: string;
  let runNimbus: ReturnType<typeof vi.fn<SlashingExportDeps["runNimbus"]>>;
  let exported: string | null;

  const read = (record = CREATED, lastRunEndMs = 0): Promise<string> =>
    readSlashingProtection(
      {
        nodeRoot: root,
        networkDir: "/chain-config/devnet",
        genesisValidatorsRoot: ROOT,
        runNimbus,
      },
      record,
      lastRunEndMs,
    );
  async function addDatabase(): Promise<void> {
    const validators = join(root, "nimbus", "validators");
    await mkdir(validators, { recursive: true });
    await writeFile(join(validators, "slashing_protection.sqlite3"), "db");
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "cointmu-export-"));
    exported = SIGNED;
    runNimbus = vi.fn(async (args: readonly string[]) => {
      if (exported !== null) await writeFile(args.at(-1) ?? "", exported);
    });
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("gives an empty history without running Nimbus when it has no database", async () => {
    expect(await read()).toBe(EMPTY);
    expect(runNimbus).not.toHaveBeenCalled();
  });

  it("asks Nimbus for this key only and keeps no temporary file", async () => {
    await addDatabase();

    expect(JSON.parse(await read())).toEqual(JSON.parse(SIGNED));

    expect(runNimbus.mock.calls[0]?.[0].slice(0, -1)).toEqual([
      "slashingdb",
      "export",
      "--network=/chain-config/devnet",
      `--data-dir=${join(root, "nimbus")}`,
      `--validator=${PUBKEY}`,
    ]);
    expect(await readdir(root)).toEqual(["nimbus"]);
  });

  it.each([
    ["fails", () => Promise.reject(new Error("exit 1"))],
    ["writes no file", async () => {}],
  ])("gives no empty history when Nimbus %s", async (_, run) => {
    await addDatabase();
    runNimbus.mockImplementation(run);

    await expect(read()).rejects.toMatchObject({ code: "EXPORT_FAILED" });
    expect(await readdir(root)).toEqual(["nimbus"]);
  });

  it("gives back the file an imported, held key came with", async () => {
    await writeHeldKeystore(
      root,
      { pubkey: PUBKEY_HEX } as unknown as IKeystore,
      { nowMs: CREATED_AT_MS, slashingJson: SIGNED },
    );

    const json = await read({
      ...CREATED,
      origin: KeyOrigin.IMPORTED,
      slashingProtection: SlashingProtection.FILE,
    });

    expect(JSON.parse(json)).toEqual(JSON.parse(SIGNED));
    expect(runNimbus).not.toHaveBeenCalled();
  });

  it("claims no empty history for a key imported without a file", async () => {
    const record = {
      ...CREATED,
      origin: KeyOrigin.IMPORTED,
      slashingProtection: SlashingProtection.CONFIRMED_NONE,
    };

    await expect(read(record)).rejects.toMatchObject({
      code: "NO_SLASHING_HISTORY",
    });
  });

  it.each([
    ["without a file", SlashingProtection.CONFIRMED_NONE],
    ["with a file", SlashingProtection.FILE],
  ])(
    "asks Nimbus for an imported key %s once it ran here (L14)",
    async (_, slashingProtection) => {
      await addDatabase();
      const record = {
        ...CREATED,
        origin: KeyOrigin.IMPORTED,
        slashingProtection,
      };

      expect(JSON.parse(await read(record, 1))).toEqual(JSON.parse(SIGNED));
      expect(runNimbus).toHaveBeenCalledOnce();
    },
  );
});
