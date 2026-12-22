import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { IKeystore } from "@chainsafe/bls-keystore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KeyOrigin,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";
import {
  KEYMANAGER_TIMEOUT_MS,
  type KeymanagerClient,
  KeymanagerError,
} from "../nimbus/keymanagerClient";
import type { NimbusHandle } from "../nimbus/nimbusProcess";
import { writeActiveKeystore, writePasswordFile } from "./keyFiles";
import {
  KEY_RECORD_KEY,
  readLastRunEndMs,
  setKeyStates,
  type ValidatorKeyRecord,
  writeKeyRecord,
} from "./keyRecord";
import type { KeyVault } from "./keyVault";
import { TEST_NOW_MS, temporaryVault } from "./keyVault.fixtures";
import { savePassword } from "./passwordStore";
import {
  holdForeignKeys,
  KEY_LOAD_POLL_MS,
  KEY_LOAD_TIMEOUT_MS,
  type KeyLoadDeps,
  spawnWithKey,
} from "./startGuard";

const EPOCH = 100;
const PASSWORD = "the password";
const MINE_HEX = "ab".repeat(48);
const MINE = `0x${MINE_HEX}`;
const FOREIGN_HEX = "cd".repeat(48);
const FOREIGN = `0x${FOREIGN_HEX}`;
const WALLET = `0x${"11".repeat(20)}`;
const OTHER_WALLET = `0x${"22".repeat(20)}`;

const keystoreOf = (hex: string): IKeystore =>
  ({ pubkey: hex }) as unknown as IKeystore;

describe("key start guard", () => {
  let vault: KeyVault;
  let clockMs: number;

  const validators = (): Promise<string[]> =>
    readdir(join(vault.nodeRoot, "nimbus", "validators")).catch(() => []);
  const secrets = (): Promise<string[]> =>
    readdir(join(vault.nodeRoot, "nimbus", "secrets")).catch(() => []);

  /** The created key of this install, with its record, state and keystore. */
  async function addMyKey(over: Partial<ValidatorKeyRecord> = {}) {
    await writeActiveKeystore(vault.nodeRoot, keystoreOf(MINE_HEX));
    setKeyStates(vault.store, [MINE], ValidatorKeyState.ACTIVE_HERE);
    writeKeyRecord(vault.store, {
      pubkey: MINE,
      origin: KeyOrigin.CREATED,
      createdAtMs: TEST_NOW_MS,
      slashingProtection: SlashingProtection.NEW_KEY,
      signingNotBeforeEpoch: null,
      ...(await savePassword(vault.passwords, PASSWORD)),
      ...over,
    });
  }

  beforeEach(async () => {
    clockMs = TEST_NOW_MS;
    vault = { ...(await temporaryVault()), now: () => clockMs };
    await mkdir(join(vault.nodeRoot, "hold"));
  });
  afterEach(() => rm(vault.nodeRoot, { recursive: true, force: true }));

  describe("holdForeignKeys", () => {
    it("keeps the key created here and holds every other one (V1)", async () => {
      await addMyKey();
      await writeActiveKeystore(vault.nodeRoot, keystoreOf(FOREIGN_HEX));

      expect(await holdForeignKeys(vault, EPOCH)).toEqual([FOREIGN]);

      expect(await validators()).toEqual([MINE]);
      expect(await readdir(join(vault.nodeRoot, "hold"))).toEqual([
        `${FOREIGN}-${TEST_NOW_MS}`,
      ]);
    });

    it("keeps an imported key once the guard released it (phase 14)", async () => {
      await addMyKey({ origin: KeyOrigin.IMPORTED });

      expect(await holdForeignKeys(vault, EPOCH)).toEqual([]);

      expect(await validators()).toEqual([MINE]);
    });

    it.each([
      ["blocked", {}, "blocked"],
      ["moved out", {}, "moved-out"],
      ["held", {}, "held"],
      ["too early to sign", { signingNotBeforeEpoch: 101 }, "active-here"],
    ] as const)("holds a key that is %s", async (_, over, state) => {
      await addMyKey(over);
      setKeyStates(vault.store, [MINE], state);

      expect(await holdForeignKeys(vault, EPOCH)).toEqual([MINE]);

      expect(await validators()).toEqual([]);
    });

    // Nimbus v26.11.2 loads such a file with no password, whatever key it names.
    it("holds the key's own folder when it has a remote keystore", async () => {
      await addMyKey();
      await writeFile(
        join(vault.nodeRoot, "nimbus/validators", MINE, "remote_keystore.json"),
        JSON.stringify({ pubkey: FOREIGN }),
      );

      expect(await holdForeignKeys(vault, EPOCH)).toEqual([MINE]);

      expect(await validators()).toEqual([]);
    });

    it("holds every key when the record is malformed", async () => {
      await addMyKey();
      vault.store.set(KEY_RECORD_KEY, { pubkey: MINE });
      const error = vi.spyOn(console, "error").mockReturnValue();

      expect(await holdForeignKeys(vault, EPOCH)).toEqual([MINE]);

      expect(error).toHaveBeenCalledOnce();
      error.mockRestore();
    });
  });

  describe("spawnWithKey", () => {
    let exit: (code: number) => void;
    let handle: NimbusHandle;
    let fee: string;
    let api: KeymanagerClient;
    let sleeps: number;

    const load = (over: Partial<KeyLoadDeps> = {}): KeyLoadDeps => ({
      vault,
      epoch: EPOCH,
      api,
      feeRecipient: WALLET,
      // No deposit yet: the check passes (keyGuard.test.ts covers the rest).
      checkLiveness: async () => ({ kind: "no-validator" }),
      importSlashing: async () => undefined,
      sleep: async (ms) => {
        sleeps += 1;
        clockMs += ms;
      },
      ...over,
    });

    beforeEach(() => {
      sleeps = 0;
      fee = OTHER_WALLET;
      handle = {
        pid: 1,
        exited: new Promise((resolve) => (exit = resolve)),
        stop: async () => {},
      };
      api = {
        listKeystores: async () => [MINE],
        deleteKeystores: async () => null,
        getFeeRecipient: async () => fee,
        setFeeRecipient: async (_, address) => void (fee = address),
      };
    });

    // Supervision restarts Nimbus through spawnWithKey, not the start steps.
    it("holds a key that appeared since the last start, before each spawn", async () => {
      await addMyKey();
      await writeActiveKeystore(vault.nodeRoot, keystoreOf(FOREIGN_HEX));
      let seen: string[] = [];

      const { loaded } = await spawnWithKey(load(), async () => {
        seen = await validators();
        return handle;
      });
      await loaded;

      expect(seen).toEqual([MINE]);
    });

    it("does not spawn when a key cannot be moved to hold", async () => {
      await writeActiveKeystore(vault.nodeRoot, keystoreOf(FOREIGN_HEX));
      await rm(join(vault.nodeRoot, "hold"), { recursive: true });
      const spawn = vi.fn(async () => handle);

      await expect(spawnWithKey(load(), spawn)).rejects.toThrow(/ENOENT/);

      expect(spawn).not.toHaveBeenCalled();
    });

    it("writes the password before the spawn and removes it once loaded", async () => {
      await addMyKey();
      let seen = "";

      const { loaded } = await spawnWithKey(load(), async () => {
        seen = await readFile(
          join(vault.nodeRoot, "nimbus", "secrets", MINE),
          "utf8",
        );
        return handle;
      });

      expect(await loaded).toBe(true);
      expect(seen).toBe(PASSWORD);
      expect(await secrets()).toEqual([]);
      expect(fee).toBe(WALLET);
    });

    it("waits while the keymanager is not up or has not loaded the key", async () => {
      await addMyKey();
      const answers = [
        () => Promise.reject(new KeymanagerError("LIST_KEYSTORES", null)),
        async () => [],
        async () => [MINE],
      ];
      const listKeystores = (): Promise<string[]> =>
        answers[sleeps]?.() ?? Promise.resolve([]);

      const { loaded } = await spawnWithKey(
        load({ api: { ...api, listKeystores } }),
        async () => handle,
      );

      expect(await loaded).toBe(true);
      expect(sleeps).toBe(2);
    });

    it("removes the password and says so when the key never loads", async () => {
      await addMyKey();
      const warn = vi.spyOn(console, "warn").mockReturnValue();

      const { loaded } = await spawnWithKey(
        load({ api: { ...api, listKeystores: async () => [] } }),
        async () => handle,
      );

      expect(await loaded).toBe(false);
      expect(sleeps).toBe(KEY_LOAD_TIMEOUT_MS / KEY_LOAD_POLL_MS);
      expect(await secrets()).toEqual([]);
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
    });

    it("keeps the time limit when each call hangs until its timeout", async () => {
      await addMyKey();
      const startMs = clockMs;
      const warn = vi.spyOn(console, "warn").mockReturnValue();
      const listKeystores = (): Promise<string[]> => {
        clockMs += KEYMANAGER_TIMEOUT_MS;
        return Promise.reject(new KeymanagerError("LIST_KEYSTORES", null));
      };

      const { loaded } = await spawnWithKey(
        load({ api: { ...api, listKeystores } }),
        async () => handle,
      );

      expect(await loaded).toBe(false);
      expect(clockMs - startMs).toBeLessThanOrEqual(
        KEY_LOAD_TIMEOUT_MS + KEYMANAGER_TIMEOUT_MS + KEY_LOAD_POLL_MS,
      );
      warn.mockRestore();
    });

    it("records when a Nimbus that had the key ends, whatever the cause (L4)", async () => {
      await addMyKey();
      await spawnWithKey(load(), async () => handle);
      expect(readLastRunEndMs(vault.store, MINE)).toBe(0);
      clockMs += 60_000;

      exit(0);

      await vi.waitFor(() =>
        expect(readLastRunEndMs(vault.store, MINE)).toBe(clockMs),
      );
    });

    it("removes the password as soon as Nimbus exits", async () => {
      await addMyKey();
      const { loaded } = await spawnWithKey(
        load({
          api: { ...api, listKeystores: async () => [] },
          sleep: () => new Promise(() => undefined),
        }),
        async () => handle,
      );
      expect(await secrets()).toEqual([MINE]);

      exit(1);

      expect(await loaded).toBe(false);
      expect(await secrets()).toEqual([]);
    });

    it.each([
      ["gives no process", async () => null],
      ["throws", () => Promise.reject(new Error("no binary"))],
    ])("removes the password when the spawn %s", async (_, spawn) => {
      await addMyKey();

      await spawnWithKey(load(), spawn).catch(() => undefined);

      expect(await secrets()).toEqual([]);
    });

    it("writes no password without a loadable key, and clears a stale one", async () => {
      await addMyKey();
      setKeyStates(vault.store, [MINE], ValidatorKeyState.BLOCKED);
      await writePasswordFile(vault.nodeRoot, MINE, "left by a crash");
      let seen: string[] | null = null;

      const { loaded } = await spawnWithKey(load(), async () => {
        seen = await secrets();
        return handle;
      });

      expect(seen).toEqual([]);
      expect(await loaded).toBe(false);
      expect(
        await readdir(join(vault.nodeRoot, "hold", `${MINE}-${TEST_NOW_MS}`)),
      ).toEqual(["validator"]);
    });

    it("moves another key to hold with its password, which may be the only copy", async () => {
      await writeActiveKeystore(vault.nodeRoot, keystoreOf(FOREIGN_HEX));
      await writePasswordFile(vault.nodeRoot, FOREIGN, "theirs");

      await spawnWithKey(load(), async () => handle);

      const secret = readFile(
        join(vault.nodeRoot, "hold", `${FOREIGN}-${TEST_NOW_MS}`, "secret"),
        "utf8",
      );
      await expect(secret).resolves.toBe("theirs");
    });

    it("does not spawn when the password cannot be read back", async () => {
      await addMyKey({ encryptedPassword: null });
      const spawn = vi.fn(async () => handle);

      await expect(spawnWithKey(load(), spawn)).rejects.toMatchObject({
        code: "PASSWORD_UNAVAILABLE",
      });

      expect(spawn).not.toHaveBeenCalled();
    });

    it("leaves the fee recipient alone when it is right or there is no wallet", async () => {
      await addMyKey();
      const setFeeRecipient = vi.fn(async () => {});
      fee = WALLET.toUpperCase().replace("0X", "0x");

      const same = await spawnWithKey(
        load({ api: { ...api, setFeeRecipient } }),
        async () => handle,
      );
      await same.loaded;
      fee = OTHER_WALLET;
      const none = await spawnWithKey(
        load({ api: { ...api, setFeeRecipient }, feeRecipient: null }),
        async () => handle,
      );
      await none.loaded;

      expect(setFeeRecipient).not.toHaveBeenCalled();
    });

    it("still counts the key as loaded when the fee recipient fails", async () => {
      await addMyKey();
      const error = vi.spyOn(console, "error").mockReturnValue();
      const getFeeRecipient = (): Promise<string> =>
        Promise.reject(new KeymanagerError("GET_FEE_RECIPIENT", 500));

      const { loaded } = await spawnWithKey(
        load({ api: { ...api, getFeeRecipient } }),
        async () => handle,
      );

      expect(await loaded).toBe(true);
      expect(error).toHaveBeenCalledOnce();
      error.mockRestore();
    });
  });
});
