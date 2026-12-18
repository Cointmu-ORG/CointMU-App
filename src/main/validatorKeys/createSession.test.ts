import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KeyOrigin,
  PasswordStorage,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";
import {
  CREATE_SESSION_TTL_MS,
  createKeyCreation,
  type KeyCreation,
} from "./createSession";
import { KEY_STATES_KEY, readKeyRecord, readKeyState } from "./keyRecord";
import { decryptKeystore, publicKeyOf } from "./keystore";
import { type KeyVault, sealKey } from "./keyVault";
import {
  SCRYPT_TEST_TIMEOUT_MS,
  TEST_NOW_MS,
  temporaryVault,
} from "./keyVault.fixtures";
import { deriveSigningKey, signingKeyPath } from "./mnemonic";
import { loadPassword } from "./passwordStore";
import { holdForeignKeys } from "./startGuard";
import { ValidatorKeyErrorCode } from "./validatorKeyError";

const WORD_COUNT = 24;
const WRONG = ["wrong", "wrong", "wrong"];

describe("key creation", { timeout: SCRYPT_TEST_TIMEOUT_MS }, () => {
  let vault: KeyVault;
  let creation: KeyCreation;

  const answersOf = (shown: ReturnType<KeyCreation["begin"]>): string[] =>
    shown.checkPositions.map((position) => shown.words[position] ?? "");
  const writtenKeys = (): Promise<string[]> =>
    readdir(join(vault.nodeRoot, "nimbus", "validators")).catch(() => []);

  beforeEach(async () => {
    vault = await temporaryVault();
    creation = createKeyCreation(vault);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await rm(vault.nodeRoot, { recursive: true, force: true });
  });

  it("shows 24 words and asks for 3 different ones", () => {
    const shown = creation.begin();

    expect(shown.words).toHaveLength(WORD_COUNT);
    expect(new Set(shown.checkPositions).size).toBe(3);
    for (const position of shown.checkPositions) {
      expect(shown.words[position]).toMatch(/^[a-z]{3,8}$/);
    }
  });

  it("writes the key of the shown mnemonic once the words match", async () => {
    const shown = creation.begin();
    const secret = deriveSigningKey(shown.words.join(" "), 0);
    const expected = `0x${Buffer.from(publicKeyOf(secret)).toString("hex")}`;

    const typed = answersOf(shown).map((word) => ` ${word.toUpperCase()} `);
    const pubkey = await creation.confirm(typed);

    expect(pubkey).toBe(expected);
    expect(await writtenKeys()).toEqual([expected]);
    const record = readKeyRecord(vault.store);
    expect(record).toMatchObject({
      pubkey: expected,
      origin: KeyOrigin.CREATED,
      createdAtMs: TEST_NOW_MS,
      slashingProtection: SlashingProtection.NEW_KEY,
      signingNotBeforeEpoch: null,
      passwordStorage: PasswordStorage.SAFE_STORAGE,
    });
    expect(readKeyState(vault.store, expected)).toBe(
      ValidatorKeyState.ACTIVE_HERE,
    );
    const keystore: unknown = JSON.parse(
      await readFile(
        join(vault.nodeRoot, "nimbus", "validators", expected, "keystore.json"),
        "utf8",
      ),
    );
    if (record === null) throw new Error("no record");
    const password = await loadPassword(vault.passwords, record);
    expect(await decryptKeystore(keystore, password)).toEqual(secret);
  });

  it("leaves the mnemonic in no file and no store value", async () => {
    const shown = creation.begin();
    await creation.confirm(answersOf(shown));

    const entries = await readdir(vault.nodeRoot, {
      recursive: true,
      withFileTypes: true,
    });
    const files = entries.filter((entry) => entry.isFile());
    expect(files).toHaveLength(1);
    for (const file of files) {
      const text = await readFile(join(file.parentPath, file.name), "utf8");
      expect(text).not.toContain(shown.words.slice(0, 3).join(" "));
    }
    expect(JSON.stringify(readKeyRecord(vault.store))).not.toContain(
      shown.words.slice(0, 3).join(" "),
    );
  });

  it("writes nothing for wrong words and lets the user try again", async () => {
    const shown = creation.begin();

    await expect(creation.confirm(WRONG)).rejects.toMatchObject({
      code: ValidatorKeyErrorCode.CHECK_FAILED,
    });
    expect(await writtenKeys()).toEqual([]);
    expect(readKeyRecord(vault.store)).toBeNull();

    await creation.confirm(answersOf(shown));
    expect(await writtenKeys()).toHaveLength(1);
  });

  it("drops the mnemonic after 3 failed checks", async () => {
    const shown = creation.begin();
    for (let failure = 1; failure <= 3; failure++) {
      await expect(creation.confirm(WRONG)).rejects.toMatchObject({
        code: ValidatorKeyErrorCode.CHECK_FAILED,
      });
    }

    await expect(creation.confirm(answersOf(shown))).rejects.toMatchObject({
      code: ValidatorKeyErrorCode.NO_SESSION,
    });
  });

  it("drops the mnemonic on cancel", async () => {
    const shown = creation.begin();

    creation.cancel();

    await expect(creation.confirm(answersOf(shown))).rejects.toMatchObject({
      code: ValidatorKeyErrorCode.NO_SESSION,
    });
    expect(await writtenKeys()).toEqual([]);
  });

  it("drops the mnemonic after the time limit", async () => {
    vi.useFakeTimers();
    const shown = creation.begin();

    vi.advanceTimersByTime(CREATE_SESSION_TTL_MS);

    await expect(creation.confirm(answersOf(shown))).rejects.toMatchObject({
      code: ValidatorKeyErrorCode.NO_SESSION,
    });
  });

  it("confirms only the mnemonic of the latest begin", async () => {
    const first = creation.begin();
    const second = creation.begin();
    expect(second.words).not.toEqual(first.words);

    const pubkey = await creation.confirm(answersOf(second));

    const secret = deriveSigningKey(second.words.join(" "), 0);
    expect(pubkey).toBe(
      `0x${Buffer.from(publicKeyOf(secret)).toString("hex")}`,
    );
  });

  it("refuses a second key on this install (N14)", async () => {
    await creation.confirm(answersOf(creation.begin()));

    expect(() => creation.begin()).toThrow(
      expect.objectContaining({ code: ValidatorKeyErrorCode.KEY_EXISTS }),
    );
  });

  it("keeps the new key in place when a full start checks keys meanwhile", async () => {
    await mkdir(join(vault.nodeRoot, "hold"));
    let held: Promise<readonly string[]> = Promise.resolve([]);
    const { set } = vault.store;
    const store = {
      ...vault.store,
      // The keystore is on disk now, but its record is not written yet.
      set: (key: string, value: unknown): void => {
        if (key === KEY_STATES_KEY) held = holdForeignKeys(vault, 0);
        set(key, value);
      },
    };
    creation = createKeyCreation({ ...vault, store });

    const pubkey = await creation.confirm(answersOf(creation.begin()));

    expect(await held).toEqual([]);
    expect(await writtenKeys()).toEqual([pubkey]);
  });

  it("zeroes the secret key after it is encrypted", async () => {
    const shown = creation.begin();
    const secret = deriveSigningKey(shown.words.join(" "), 0);

    await sealKey(secret, signingKeyPath(0));

    expect(secret.every((byte) => byte === 0)).toBe(true);
  });
});
