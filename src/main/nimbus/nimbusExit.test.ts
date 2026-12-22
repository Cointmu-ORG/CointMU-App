import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  decideNimbusExit,
  DOPPELGANGER_EXIT_CODE,
  hasValidatorKeys,
  moveValidatorKeysToHold,
  NIMBUS_RESTART_WINDOW_MS,
} from "./nimbusExit";
import {
  FIXTURE_PUBKEY,
  SLASHING_DB_FILES,
  writeFixtureKey,
  writeSlashingDb,
} from "./nimbusExit.fixtures";

const NOW_MS = 1_000_000_000;
const CRASH = 1;
const READ_ONLY_DIR = 0o500;
const OWNER_ONLY_DIR = 0o700;

function decide(over: Partial<Parameters<typeof decideNimbusExit>[0]> = {}) {
  return decideNimbusExit({
    code: CRASH,
    isIntentional: false,
    hasKeys: false,
    exitTimesMs: [],
    nowMs: NOW_MS,
    ...over,
  });
}

describe("decideNimbusExit", () => {
  it("129 with a key holds the key and restarts without it", () => {
    expect(decide({ code: DOPPELGANGER_EXIT_CODE, hasKeys: true })).toEqual({
      kind: "hold-keys-and-restart",
    });
  });

  it("129 without a key restarts with backoff", () => {
    expect(decide({ code: DOPPELGANGER_EXIT_CODE })).toEqual({
      kind: "restart",
      delayMs: 5_000,
    });
  });

  it("other exits restart after 5, 15 and 45 seconds", () => {
    const delays = [0, 1, 2].map((earlier) =>
      decide({ exitTimesMs: Array(earlier).fill(NOW_MS - 1_000) }),
    );

    expect(delays).toEqual([
      { kind: "restart", delayMs: 5_000 },
      { kind: "restart", delayMs: 15_000 },
      { kind: "restart", delayMs: 45_000 },
    ]);
  });

  it("gives up on the 4th exit within 10 minutes", () => {
    expect(
      decide({ exitTimesMs: [NOW_MS - 3, NOW_MS - 2, NOW_MS - 1] }),
    ).toEqual({ kind: "give-up" });
  });

  it("an exit after the window starts a new count", () => {
    const old = NOW_MS - NIMBUS_RESTART_WINDOW_MS - 1;

    expect(decide({ exitTimesMs: [old, old, old] })).toEqual({
      kind: "restart",
      delayMs: 5_000,
    });
  });

  it("an intentional stop is not restarted", () => {
    expect(decide({ isIntentional: true, code: 0 })).toEqual({
      kind: "stopped",
    });
  });
});

describe("moveValidatorKeysToHold", () => {
  let root: string;
  let nimbus: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cointmu-hold-"));
    nimbus = join(root, "nimbus");
    mkdirSync(join(root, "hold"));
  });

  afterEach(() => {
    chmodSync(join(root, "hold"), OWNER_ONLY_DIR);
    rmSync(root, { recursive: true, force: true });
  });

  it("moves the keystore and its secret together into hold", async () => {
    writeFixtureKey(nimbus);

    const moved = await moveValidatorKeysToHold(root, NOW_MS);

    const held = join(root, "hold", `${FIXTURE_PUBKEY}-${NOW_MS}`);
    expect(moved).toEqual([FIXTURE_PUBKEY]);
    expect(existsSync(join(held, "validator", "keystore.json"))).toBe(true);
    expect(existsSync(join(held, "secret"))).toBe(true);
    expect(readdirSync(join(nimbus, "validators"))).toEqual([]);
    expect(readdirSync(join(nimbus, "secrets"))).toEqual([]);
  });

  it("reports keys only while validators holds one", async () => {
    expect(await hasValidatorKeys(root)).toBe(false);
    writeFixtureKey(nimbus);

    expect(await hasValidatorKeys(root)).toBe(true);
  });

  it("does not count Nimbus's slashing protection database as a key", async () => {
    writeSlashingDb(nimbus);

    expect(await hasValidatorKeys(root)).toBe(false);
  });

  it("leaves the slashing protection database in validators", async () => {
    writeSlashingDb(nimbus);
    writeFixtureKey(nimbus);

    const moved = await moveValidatorKeysToHold(root, NOW_MS);

    expect(moved).toEqual([FIXTURE_PUBKEY]);
    expect(readdirSync(join(nimbus, "validators")).sort()).toEqual([
      ...SLASHING_DB_FILES,
    ]);
    expect(readdirSync(join(root, "hold"))).toEqual([
      `${FIXTURE_PUBKEY}-${NOW_MS}`,
    ]);
  });

  it("reports each key as it moves, so one that fails leaves the others marked (minor 8)", async () => {
    writeFixtureKey(nimbus);
    const second = `0x${"cd".repeat(48)}`;
    mkdirSync(join(nimbus, "validators", second), { recursive: true });
    // The second key's hold folder is taken, so its move fails.
    mkdirSync(join(root, "hold", `${second}-${NOW_MS}`));
    const reported: string[] = [];

    await expect(
      moveValidatorKeysToHold(
        root,
        NOW_MS,
        () => true,
        (pubkey) => reported.push(pubkey),
      ),
    ).rejects.toThrow(/EEXIST/);

    expect(reported).toEqual([FIXTURE_PUBKEY]);
  });

  it.runIf(process.platform !== "win32")(
    "throws when hold cannot take the key, and leaves the key in place",
    async () => {
      writeFixtureKey(nimbus);
      chmodSync(join(root, "hold"), READ_ONLY_DIR);

      await expect(moveValidatorKeysToHold(root, NOW_MS)).rejects.toThrow();
      expect(readdirSync(join(nimbus, "validators"))).toEqual([FIXTURE_PUBKEY]);
    },
  );
});
