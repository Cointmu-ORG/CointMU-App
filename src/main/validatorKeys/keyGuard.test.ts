import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { IKeystore } from "@chainsafe/bls-keystore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HoldReason,
  KeyOrigin,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";
import { writeActiveKeystore, writeHeldKeystore } from "./keyFiles";
import {
  guardKeys,
  holdKeysForOrphan,
  type KeyGuardDeps,
  recordOrphanRunEnd,
} from "./keyGuard";
import {
  readClearEpochs,
  readHoldReason,
  readKeyState,
  readLastRunEndMs,
  setHoldReason,
  setKeyStates,
  setLastRunEndMs,
  type ValidatorKeyRecord,
  writeClearEpochs,
  writeKeyRecord,
} from "./keyRecord";
import type { KeyVault } from "./keyVault";
import { TEST_NOW_MS, temporaryVault } from "./keyVault.fixtures";
import type { LivenessResult } from "./livenessCheck";

const EPOCH = 100;
const MINE_HEX = "ab".repeat(48);
const MINE = `0x${MINE_HEX}`;
const FOREIGN = `0x${"cd".repeat(48)}`;
const SLASHING = '{"from":"the user"}';
const NOTHING_LOADS = { loadable: null, released: false };

const keystoreOf = (hex: string): IKeystore =>
  ({ pubkey: hex }) as unknown as IKeystore;
const clear = (rewardsEpoch: number | null): LivenessResult => ({
  kind: "clear",
  rewardsEpoch,
  finalizedEpoch: EPOCH,
});

describe("guardKeys (phase 14 L5, L6)", () => {
  let vault: KeyVault;
  let liveness: LivenessResult;
  let imports: [string, string][];
  let checks: [string, number][];

  const validators = (): Promise<string[]> =>
    readdir(join(vault.nodeRoot, "nimbus", "validators")).catch(() => []);
  const held = (): Promise<string[]> =>
    readdir(join(vault.nodeRoot, "hold")).catch(() => []);

  const deps = (over: Partial<KeyGuardDeps> = {}): KeyGuardDeps => ({
    vault,
    epoch: EPOCH,
    checkLiveness: async (pubkey, notBeforeMs) => {
      checks.push([pubkey, notBeforeMs]);
      return liveness;
    },
    importSlashing: async (pubkey, json) => void imports.push([pubkey, json]),
    ...over,
  });

  function record(over: Partial<ValidatorKeyRecord> = {}): void {
    writeKeyRecord(vault.store, {
      pubkey: MINE,
      origin: KeyOrigin.CREATED,
      createdAtMs: TEST_NOW_MS,
      slashingProtection: SlashingProtection.NEW_KEY,
      signingNotBeforeEpoch: null,
      passwordStorage: "file",
      encryptedPassword: null,
      ...over,
    });
  }

  async function activeKey(): Promise<void> {
    record();
    setKeyStates(vault.store, [MINE], ValidatorKeyState.ACTIVE_HERE);
    await writeActiveKeystore(vault.nodeRoot, keystoreOf(MINE_HEX));
  }

  async function importedHeldKey(slashingJson: string | null): Promise<void> {
    record({
      origin: KeyOrigin.IMPORTED,
      slashingProtection:
        slashingJson === null
          ? SlashingProtection.CONFIRMED_NONE
          : SlashingProtection.FILE,
    });
    setKeyStates(vault.store, [MINE], ValidatorKeyState.HELD);
    setHoldReason(vault.store, MINE, HoldReason.IMPORTED);
    await writeHeldKeystore(vault.nodeRoot, keystoreOf(MINE_HEX), {
      nowMs: TEST_NOW_MS,
      slashingJson,
    });
  }

  beforeEach(async () => {
    vault = { ...(await temporaryVault()), now: () => TEST_NOW_MS + 5 };
    // prepareNodeFiles makes it; moving a key fails without it.
    await mkdir(join(vault.nodeRoot, "hold"), { mode: 0o700 });
    liveness = clear(EPOCH - 2);
    imports = [];
    checks = [];
  });
  afterEach(() => rm(vault.nodeRoot, { recursive: true, force: true }));

  it("keeps an active key when the check is clear, from its last run on", async () => {
    await activeKey();
    setLastRunEndMs(vault.store, [MINE], 1234);

    expect(await guardKeys(deps())).toEqual({
      loadable: MINE,
      released: false,
    });

    expect(await validators()).toEqual([MINE]);
    expect(checks).toEqual([[MINE, 1234]]);
    expect(readClearEpochs(vault.store, MINE)).toEqual([EPOCH - 2]);
  });

  it.each([
    [{ kind: "live", by: "gw-a" }, ValidatorKeyState.BLOCKED, null],
    [
      { kind: "unchecked", reason: "one gateway" },
      ValidatorKeyState.HELD,
      HoldReason.UNCHECKED,
    ],
    [{ kind: "exited" }, ValidatorKeyState.EXITED, null],
  ] as const)("holds an active key for %o", async (result, state, reason) => {
    await activeKey();
    liveness = result;

    expect(await guardKeys(deps())).toEqual(NOTHING_LOADS);

    expect(await validators()).toEqual([]);
    expect(await held()).toEqual([`${MINE}-${TEST_NOW_MS + 5}`]);
    expect(readKeyState(vault.store, MINE)).toBe(state);
    expect(readHoldReason(vault.store, MINE)).toBe(reason);
  });

  it("releases a held import after 3 clear epochs, its slashing file first", async () => {
    await importedHeldKey(SLASHING);
    writeClearEpochs(vault.store, MINE, [EPOCH - 4, EPOCH - 3]);

    expect(await guardKeys(deps())).toEqual({ loadable: MINE, released: true });

    expect(imports).toEqual([[MINE, SLASHING]]);
    expect(await validators()).toEqual([MINE]);
    expect(
      await readFile(
        join(vault.nodeRoot, "nimbus/validators", MINE, "keystore.json"),
        "utf8",
      ),
    ).toContain(MINE_HEX);
    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.ACTIVE_HERE);
    expect(readHoldReason(vault.store, MINE)).toBeNull();
    // Nimbus's database has its history from here on (L14).
    expect(readLastRunEndMs(vault.store, MINE)).toBe(TEST_NOW_MS + 5);
  });

  it("releases a held key without a file and imports nothing", async () => {
    await importedHeldKey(null);
    writeClearEpochs(vault.store, MINE, [EPOCH - 4, EPOCH - 3]);

    expect((await guardKeys(deps())).released).toBe(true);

    expect(imports).toEqual([]);
  });

  it("keeps a held key waiting with only 2 clear epochs", async () => {
    await importedHeldKey(SLASHING);
    writeClearEpochs(vault.store, MINE, [EPOCH - 3]);

    expect(await guardKeys(deps())).toEqual(NOTHING_LOADS);

    expect(await validators()).toEqual([]);
    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.HELD);
    expect(readClearEpochs(vault.store, MINE)).toEqual([EPOCH - 3, EPOCH - 2]);
  });

  it("keeps a held key in hold when its import fails, and starts without it", async () => {
    await importedHeldKey(SLASHING);
    writeClearEpochs(vault.store, MINE, [EPOCH - 4, EPOCH - 3]);
    const error = vi.spyOn(console, "error").mockReturnValue();

    const outcome = await guardKeys(
      deps({ importSlashing: () => Promise.reject(new Error("no import")) }),
    );

    expect(outcome).toEqual(NOTHING_LOADS);
    expect(await validators()).toEqual([]);
    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.HELD);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it("never checks or loads a key before its no-signing epoch", async () => {
    await importedHeldKey(null);
    record({
      origin: KeyOrigin.IMPORTED,
      signingNotBeforeEpoch: EPOCH + 1,
    });

    expect(await guardKeys(deps())).toEqual(NOTHING_LOADS);

    expect(checks).toEqual([]);
  });

  it("blocks a held key that is live elsewhere", async () => {
    await importedHeldKey(SLASHING);
    writeClearEpochs(vault.store, MINE, [EPOCH - 4, EPOCH - 3]);
    liveness = { kind: "live", by: "gw-b" };

    await guardKeys(deps());

    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.BLOCKED);
    expect(readClearEpochs(vault.store, MINE)).toEqual([]);
  });

  it.each([
    ValidatorKeyState.BLOCKED,
    ValidatorKeyState.MOVED_OUT,
    ValidatorKeyState.EXITED,
  ])("never checks or loads a %s key, and holds a copy", async (state) => {
    await activeKey();
    setKeyStates(vault.store, [MINE], state);

    expect(await guardKeys(deps())).toEqual(NOTHING_LOADS);

    expect(checks).toEqual([]);
    expect(await validators()).toEqual([]);
  });

  it("holds every other key, also with no record", async () => {
    await writeActiveKeystore(vault.nodeRoot, keystoreOf("cd".repeat(48)));

    expect(await guardKeys(deps())).toEqual(NOTHING_LOADS);

    expect(await held()).toEqual([`${FOREIGN}-${TEST_NOW_MS + 5}`]);
  });

  it("holds the key when the network has no chain parameters", async () => {
    await activeKey();

    await guardKeys(deps({ checkLiveness: null }));

    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.HELD);
    expect(readHoldReason(vault.store, MINE)).toBe(HoldReason.UNCHECKED);
  });

  it("holds the key as orphan when an older Nimbus may still run it (L9)", async () => {
    await activeKey();

    await holdKeysForOrphan(vault);

    expect(await validators()).toEqual([]);
    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.HELD);
    expect(readHoldReason(vault.store, MINE)).toBe(HoldReason.ORPHAN);
    expect(readLastRunEndMs(vault.store, MINE)).toBe(TEST_NOW_MS + 5);
  });

  it("leaves a blocked key blocked when an orphan stop fails", async () => {
    await activeKey();
    setKeyStates(vault.store, [MINE], ValidatorKeyState.BLOCKED);

    await holdKeysForOrphan(vault);

    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.BLOCKED);
  });

  it("records the stop of an orphan Nimbus as the key's last run", () => {
    record();

    recordOrphanRunEnd(vault.store, 777);

    expect(readLastRunEndMs(vault.store, MINE)).toBe(777);
  });

  it("throws when a key cannot be moved, so Nimbus does not start", async () => {
    await activeKey();
    liveness = { kind: "live", by: "gw-a" };
    await mkdir(join(vault.nodeRoot, "hold", `${MINE}-${TEST_NOW_MS + 5}`), {
      recursive: true,
    });

    await expect(guardKeys(deps())).rejects.toThrow(/EEXIST/);

    // The state changed first, so no later start loads it either.
    expect(readKeyState(vault.store, MINE)).toBe(ValidatorKeyState.BLOCKED);
  });
});
