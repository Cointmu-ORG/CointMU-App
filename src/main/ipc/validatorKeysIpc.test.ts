import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dialog, ipcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VALIDATOR_KEY_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import type {
  CreateKeyDisplay,
  ValidatorKeyResult,
} from "../../bridge/validator-keys";
import type { ChainParams } from "../network/networkProfiles";
import fixture from "../validatorKeys/fixtures/deposit-cli-v1.3.0.json";
import { KEY_RECORD_KEY } from "../validatorKeys/keyRecord";
import type { KeyVault } from "../validatorKeys/keyVault";
import {
  SCRYPT_TEST_TIMEOUT_MS,
  TEST_NOW_MS,
  temporaryVault,
} from "../validatorKeys/keyVault.fixtures";
import { registerValidatorKeyHandlers } from "./validatorKeysIpc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

const PARAMS: ChainParams = {
  genesisValidatorsRoot: `0x${"4c".repeat(32)}`,
  genesisForkVersion: "0x10000000",
  capellaForkVersion: "0x40000000",
  beaconGenesisTime: TEST_NOW_MS / 1000 - 3600,
  slotDurationMs: 6000,
  depositContract: { address: `0x${"00".repeat(20)}`, block: 0 },
};
const FIXTURE_PUBKEY = `0x${fixture.keystore.pubkey}`;
const TEXT = { title: "Pick", filterName: "JSON" };

describe("validator key IPC", { timeout: SCRYPT_TEST_TIMEOUT_MS }, () => {
  let vault: KeyVault;
  let params: ChainParams | null;
  let dropPending: () => void;
  let handlers: Map<string, Handler>;

  const call = (channel: string, ...args: unknown[]): Promise<unknown> => {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`${channel} is not registered`);
    return handler(null, ...args);
  };
  const begin = async (): Promise<CreateKeyDisplay> => {
    const result = (await call(
      CHANNELS.CREATE_BEGIN,
    )) as ValidatorKeyResult<CreateKeyDisplay>;
    if (!result.ok) throw new Error(result.code);
    return result.value;
  };
  const answersOf = (shown: CreateKeyDisplay): (string | undefined)[] =>
    shown.checkPositions.map((position) => shown.words[position]);
  async function pick(channel: string, text: string): Promise<unknown> {
    const path = join(vault.nodeRoot, "picked.json");
    await writeFile(path, text);
    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({
      canceled: false,
      filePaths: [path],
    });
    const result = await call(channel, TEXT);
    await rm(path);
    return result;
  }

  beforeEach(async () => {
    vault = await temporaryVault();
    params = PARAMS;
    handlers = new Map();
    vi.mocked(ipcMain.handle).mockImplementation((channel, handler) => {
      handlers.set(channel, handler as Handler);
    });
    dropPending = registerValidatorKeyHandlers({
      vault,
      chainParams: () => params,
      readSlashing: async () => "the history",
    });
  });
  afterEach(() => rm(vault.nodeRoot, { recursive: true, force: true }));

  it("registers exactly the enum commands", () => {
    expect([...handlers.keys()].sort()).toEqual(Object.values(CHANNELS).sort());
  });

  it("creates a key and shows it without its password", async () => {
    const shown = await begin();

    const created = await call(CHANNELS.CREATE_CONFIRM, answersOf(shown));
    const summary = await call(CHANNELS.GET_SUMMARY);

    expect(created).toMatchObject({ ok: true });
    expect(summary).toEqual({
      ok: true,
      value: {
        key: {
          pubkey: (created as { value: string }).value,
          origin: "created",
          state: "active-here",
          passwordStorage: "safe-storage",
          slashingProtection: "new-key",
          exitSentAtMs: null,
        },
        isSupported: true,
        noSigningMinutes: 7,
      },
    });
  });

  it("offers nothing on a network without chain parameters", async () => {
    params = null;

    expect(await call(CHANNELS.GET_SUMMARY)).toEqual({
      ok: true,
      value: { key: null, isSupported: false, noSigningMinutes: 0 },
    });
    expect(await call(CHANNELS.CREATE_BEGIN)).toEqual({
      ok: false,
      code: "UNSUPPORTED_NETWORK",
    });
  });

  it("passes a failure on as its code only", async () => {
    await begin();

    expect(await call(CHANNELS.CREATE_CONFIRM, ["no", "no", "no"])).toEqual({
      ok: false,
      code: "CHECK_FAILED",
    });
  });

  it("hides an unexpected error and logs only its kind", async () => {
    vault.store.set(KEY_RECORD_KEY, { secret: "leak" });
    const error = vi.spyOn(console, "error").mockReturnValue();

    expect(await call(CHANNELS.GET_SUMMARY)).toEqual({
      ok: false,
      code: "UNKNOWN",
    });

    expect(JSON.stringify(error.mock.calls)).toContain("KeyRecordError");
    expect(JSON.stringify(error.mock.calls)).not.toContain("leak");
    error.mockRestore();
  });

  it.each([
    [CHANNELS.CREATE_BEGIN, ["0xab"]],
    [CHANNELS.GET_SUMMARY, ["/etc/passwd"]],
    [CHANNELS.CREATE_CONFIRM, [["a", "b"]]],
    [CHANNELS.CREATE_CONFIRM, [["a", "b", 3]]],
    [CHANNELS.CREATE_CONFIRM, [["a", "b", "c".repeat(33)]]],
    [CHANNELS.CREATE_CONFIRM, [["a", "b", "c"], "extra"]],
    [CHANNELS.IMPORT, [{ password: "x" }]],
    [CHANNELS.IMPORT, [{ password: "", isWithoutSlashingFile: true }]],
    [
      CHANNELS.IMPORT,
      [{ password: "x".repeat(1025), isWithoutSlashingFile: true }],
    ],
    [CHANNELS.IMPORT, [null]],
  ])("refuses malformed arguments of %s", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow(TypeError);
  });

  it("drops the mnemonic on cancel and when the window closes", async () => {
    const first = await begin();
    await call(CHANNELS.CREATE_CANCEL);
    const afterCancel = await call(CHANNELS.CREATE_CONFIRM, answersOf(first));
    const second = await begin();
    dropPending();
    const afterClose = await call(CHANNELS.CREATE_CONFIRM, answersOf(second));

    expect(afterCancel).toEqual({ ok: false, code: "NO_SESSION" });
    expect(afterClose).toEqual({ ok: false, code: "NO_SESSION" });
  });

  describe("import", () => {
    const request = {
      password: "wrong password",
      isWithoutSlashingFile: true,
    };

    it("names the key of the picked file, never its path or content", async () => {
      const picked = await pick(
        CHANNELS.IMPORT_PICK_KEYSTORE,
        JSON.stringify(fixture.keystore),
      );

      expect(picked).toEqual({ ok: true, value: FIXTURE_PUBKEY });
    });

    it("refuses a picked file that is no keystore", async () => {
      expect(await pick(CHANNELS.IMPORT_PICK_KEYSTORE, "{}")).toEqual({
        ok: false,
        code: "INVALID_INPUT",
      });
    });

    it("refuses a picked file over 10 MiB", async () => {
      const tooLarge = " ".repeat(10 * 1024 * 1024 + 1);

      expect(await pick(CHANNELS.IMPORT_PICK_SLASHING, tooLarge)).toEqual({
        ok: false,
        code: "INVALID_INPUT",
      });
    });

    it("gives null when the user closes the dialog", async () => {
      vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({
        canceled: true,
        filePaths: [],
      });

      expect(await call(CHANNELS.IMPORT_PICK_KEYSTORE, TEXT)).toEqual({
        ok: true,
        value: null,
      });
    });

    it("needs a picked keystore, and a slashing file or the confirmation", async () => {
      const none = await call(CHANNELS.IMPORT, request);
      await pick(
        CHANNELS.IMPORT_PICK_KEYSTORE,
        JSON.stringify(fixture.keystore),
      );
      const unconfirmed = await call(CHANNELS.IMPORT, {
        ...request,
        isWithoutSlashingFile: false,
      });

      expect(none).toEqual({ ok: false, code: "INVALID_INPUT" });
      expect(unconfirmed).toEqual({ ok: false, code: "INVALID_INPUT" });
    });

    it("uses a picked slashing file even with the box checked", async () => {
      await pick(
        CHANNELS.IMPORT_PICK_KEYSTORE,
        JSON.stringify(fixture.keystore),
      );
      await pick(CHANNELS.IMPORT_PICK_SLASHING, "not an interchange file");

      const result = await call(CHANNELS.IMPORT, {
        password: "throwaway-test-pw",
        isWithoutSlashingFile: true,
      });

      expect(result).toEqual({ ok: false, code: "INVALID_SLASHING_FILE" });
      expect(vault.store.get(KEY_RECORD_KEY)).toBeUndefined();
    });

    it("forgets the picked files on cancel", async () => {
      await pick(
        CHANNELS.IMPORT_PICK_KEYSTORE,
        JSON.stringify(fixture.keystore),
      );
      await call(CHANNELS.IMPORT_CANCEL);

      expect(await call(CHANNELS.IMPORT, request)).toEqual({
        ok: false,
        code: "INVALID_INPUT",
      });
    });
  });

  describe("export", () => {
    it("writes the history where the user chose", async () => {
      await call(CHANNELS.CREATE_CONFIRM, answersOf(await begin()));
      const filePath = join(vault.nodeRoot, "out.json");
      vi.mocked(dialog.showSaveDialog).mockResolvedValueOnce({
        canceled: false,
        filePath,
      });

      expect(await call(CHANNELS.EXPORT_SLASHING, TEXT)).toEqual({
        ok: true,
        value: true,
      });

      expect(await readFile(filePath, "utf8")).toBe("the history");
    });

    it("writes nothing when the user closes the dialog", async () => {
      await call(CHANNELS.CREATE_CONFIRM, answersOf(await begin()));
      const before = await readdir(vault.nodeRoot);
      vi.mocked(dialog.showSaveDialog).mockResolvedValueOnce({
        canceled: true,
        filePath: "",
      });

      expect(await call(CHANNELS.EXPORT_SLASHING, TEXT)).toEqual({
        ok: true,
        value: false,
      });
      expect(await readdir(vault.nodeRoot)).toEqual(before);
    });

    it("says so without a key", async () => {
      expect(await call(CHANNELS.EXPORT_SLASHING, TEXT)).toEqual({
        ok: false,
        code: "NO_KEY",
      });
    });
  });

  it("finishes writing a key before the next command looks for one (N14)", async () => {
    const shown = await begin();
    const both = await Promise.all([
      call(CHANNELS.CREATE_CONFIRM, answersOf(shown)),
      call(CHANNELS.CREATE_BEGIN),
    ]);

    expect(both[0]).toMatchObject({ ok: true });
    expect(both[1]).toEqual({ ok: false, code: "KEY_EXISTS" });
  });
});
