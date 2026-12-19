import { describe, expect, it } from "vitest";
import {
  KeyOrigin,
  PasswordStorage,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";
import {
  KEY_RECORD_KEY,
  KEY_STATES_KEY,
  KeyRecordError,
  readKeyRecord,
  readKeyState,
  setKeyStates,
  type ValidatorKeyRecord,
  writeKeyRecord,
} from "./keyRecord";

const PUBKEY = `0x${"ab".repeat(48)}`;
const OTHER = `0x${"cd".repeat(48)}`;
const RECORD: ValidatorKeyRecord = {
  pubkey: PUBKEY,
  origin: KeyOrigin.CREATED,
  createdAtMs: 1,
  slashingProtection: SlashingProtection.NEW_KEY,
  signingNotBeforeEpoch: null,
  passwordStorage: PasswordStorage.SAFE_STORAGE,
  encryptedPassword: "AAAA",
};

function memoryStore(initial: Record<string, unknown> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    get: (key: string) => values.get(key),
    set: (key: string, value: unknown) => void values.set(key, value),
  };
}

describe("key record", () => {
  it("is null without a key, and reads back what was written", () => {
    const store = memoryStore();
    expect(readKeyRecord(store)).toBeNull();

    writeKeyRecord(store, RECORD);

    expect(readKeyRecord(store)).toEqual(RECORD);
  });

  it.each([
    ["a short pubkey", { ...RECORD, pubkey: "0xabcd" }],
    ["a path as pubkey", { ...RECORD, pubkey: "../../wallet" }],
    ["an unknown origin", { ...RECORD, origin: "stolen" }],
    ["a negative epoch", { ...RECORD, signingNotBeforeEpoch: -1 }],
    ["no object", "0x"],
  ])("refuses %s instead of reading it as no key", (_, value) => {
    const store = memoryStore({ [KEY_RECORD_KEY]: value });

    expect(() => readKeyRecord(store)).toThrow(KeyRecordError);
  });

  it("sets states without losing the other keys", () => {
    const store = memoryStore({
      [KEY_STATES_KEY]: { [OTHER]: ValidatorKeyState.BLOCKED },
    });

    setKeyStates(store, [PUBKEY], ValidatorKeyState.ACTIVE_HERE);

    expect(readKeyState(store, PUBKEY)).toBe(ValidatorKeyState.ACTIVE_HERE);
    expect(readKeyState(store, OTHER)).toBe(ValidatorKeyState.BLOCKED);
  });

  it("counts a missing or unknown state as blocked", () => {
    const store = memoryStore({ [KEY_STATES_KEY]: { [PUBKEY]: "running" } });

    expect(readKeyState(store, PUBKEY)).toBe(ValidatorKeyState.BLOCKED);
    expect(readKeyState(store, OTHER)).toBe(ValidatorKeyState.BLOCKED);
  });
});
