import { describe, expect, it } from "vitest";
import {
  HoldReason,
  KeyOrigin,
  PasswordStorage,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";
import {
  CLEAR_EPOCHS_KEY,
  HOLD_REASONS_KEY,
  KEY_RECORD_KEY,
  KEY_STATES_KEY,
  KeyRecordError,
  readClearEpochs,
  readHoldReason,
  readKeyRecord,
  readKeyState,
  readLastRunEndMs,
  setHoldReason,
  setKeyStates,
  setLastRunEndMs,
  type ValidatorKeyRecord,
  writeClearEpochs,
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

  it("reads phase 12's imported-held as held (L1)", () => {
    const store = memoryStore({
      [KEY_STATES_KEY]: { [PUBKEY]: "imported-held" },
    });

    expect(readKeyState(store, PUBKEY)).toBe(ValidatorKeyState.HELD);
  });
});

describe("hold reasons, last run and clear epochs", () => {
  it("has none until one is set, and clears with null", () => {
    const store = memoryStore();
    expect(readHoldReason(store, PUBKEY)).toBeNull();

    setHoldReason(store, PUBKEY, HoldReason.UNCHECKED);
    setHoldReason(store, OTHER, HoldReason.ORPHAN);
    expect(readHoldReason(store, PUBKEY)).toBe(HoldReason.UNCHECKED);

    setHoldReason(store, PUBKEY, null);
    expect(readHoldReason(store, PUBKEY)).toBeNull();
    expect(readHoldReason(store, OTHER)).toBe(HoldReason.ORPHAN);
  });

  it("reads an unknown reason as none", () => {
    const store = memoryStore({ [HOLD_REASONS_KEY]: { [PUBKEY]: "bored" } });

    expect(readHoldReason(store, PUBKEY)).toBeNull();
  });

  it("reads 0 for a key that never ran here, else the last end", () => {
    const store = memoryStore();
    expect(readLastRunEndMs(store, PUBKEY)).toBe(0);

    setLastRunEndMs(store, [PUBKEY], 1234);

    expect(readLastRunEndMs(store, PUBKEY)).toBe(1234);
    expect(readLastRunEndMs(store, OTHER)).toBe(0);
  });

  it("never moves the last run back in time", () => {
    const store = memoryStore();
    setLastRunEndMs(store, [PUBKEY], 2000);

    setLastRunEndMs(store, [PUBKEY], 1000);

    expect(readLastRunEndMs(store, PUBKEY)).toBe(2000);
  });

  it("keeps the clear epochs it is given, and none for junk", () => {
    const store = memoryStore({ [CLEAR_EPOCHS_KEY]: { [OTHER]: ["x", -1] } });

    writeClearEpochs(store, PUBKEY, [7, 8, 9]);

    expect(readClearEpochs(store, PUBKEY)).toEqual([7, 8, 9]);
    expect(readClearEpochs(store, OTHER)).toEqual([]);
  });
});
