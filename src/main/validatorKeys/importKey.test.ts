import { randomBytes } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { create } from "@chainsafe/bls-keystore";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  HoldReason,
  KeyOrigin,
  PasswordStorage,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";
import type { ChainParams } from "../network/networkProfiles";
import {
  currentEpoch,
  epochLengthMs,
  importValidatorKey,
  mayLoadKey,
} from "./importKey";
import { findHeldFolder, writeFolderSlashingFile } from "./keyFiles";
import {
  readHoldReason,
  readKeyRecord,
  readKeyState,
  setKeyStates,
  writeKeyRecord,
} from "./keyRecord";
import { decryptKeystore, publicKeyOf } from "./keystore";
import type { KeyVault } from "./keyVault";
import {
  SCRYPT_TEST_TIMEOUT_MS,
  TEST_NOW_MS,
  temporaryVault,
} from "./keyVault.fixtures";
import {
  deriveSigningKey,
  generateValidatorMnemonic,
  signingKeyPath,
} from "./mnemonic";
import { loadPassword } from "./passwordStore";
import { exportableInterchange } from "./slashingInterchange";
import { ValidatorKeyErrorCode } from "./validatorKeyError";

const USER_PASSWORD = "a password the user also uses elsewhere";
const SLOT_MS = 6000;
const EPOCH_MS = 32 * SLOT_MS;
const PARAMS: ChainParams = {
  genesisValidatorsRoot: `0x${"4c".repeat(32)}`,
  genesisForkVersion: "0x10000000",
  capellaForkVersion: "0x40000000",
  // 10 epochs and a bit before now.
  beaconGenesisTime: (TEST_NOW_MS - 10 * EPOCH_MS - 60_000) / 1000,
  slotDurationMs: SLOT_MS,
  depositContract: { address: `0x${"00".repeat(20)}`, block: 0 },
};

const SECRET = deriveSigningKey(generateValidatorMnemonic(), 0);
const PUBKEY = `0x${Buffer.from(publicKeyOf(SECRET)).toString("hex")}`;
const SLASHING = exportableInterchange(null, {
  pubkey: PUBKEY,
  genesisValidatorsRoot: PARAMS.genesisValidatorsRoot,
});

describe("epochs", () => {
  const genesisMs = PARAMS.beaconGenesisTime * 1000;

  it("counts 32 slots from the beacon genesis", () => {
    expect(epochLengthMs(PARAMS)).toBe(EPOCH_MS);
    expect(currentEpoch(PARAMS, genesisMs)).toBe(0);
    expect(currentEpoch(PARAMS, genesisMs + EPOCH_MS - 1)).toBe(0);
    expect(currentEpoch(PARAMS, genesisMs + EPOCH_MS)).toBe(1);
  });

  it("is epoch 0 before the genesis", () => {
    expect(currentEpoch(PARAMS, genesisMs - EPOCH_MS)).toBe(0);
  });

  it("lets a key load from its first allowed epoch on", () => {
    expect(mayLoadKey({ signingNotBeforeEpoch: 13 }, 12)).toBe(false);
    expect(mayLoadKey({ signingNotBeforeEpoch: 13 }, 13)).toBe(true);
    expect(mayLoadKey({ signingNotBeforeEpoch: null }, 0)).toBe(true);
  });
});

describe("importValidatorKey", { timeout: SCRYPT_TEST_TIMEOUT_MS }, () => {
  let vault: KeyVault;
  /** PBKDF2, the library default: EIP-2335 allows it. */
  let keystoreJson = "";

  const importKey = (over: Record<string, unknown> = {}): Promise<string> =>
    importValidatorKey(vault, PARAMS, {
      keystoreJson,
      password: USER_PASSWORD,
      slashingJson: SLASHING,
      ...over,
    });

  beforeAll(async () => {
    const keystore = await create(
      USER_PASSWORD,
      SECRET,
      publicKeyOf(SECRET),
      signingKeyPath(0),
    );
    keystoreJson = JSON.stringify(keystore);
  });
  beforeEach(async () => {
    vault = await temporaryVault();
  });
  afterEach(() => rm(vault.nodeRoot, { recursive: true, force: true }));

  it("holds the key, encrypted again with a password of its own", async () => {
    expect(await importKey()).toBe(PUBKEY);

    expect(await readdir(vault.nodeRoot)).toEqual(["hold"]);
    const folder = join(vault.nodeRoot, "hold", `${PUBKEY}-${TEST_NOW_MS}`);
    const keystore: unknown = JSON.parse(
      await readFile(join(folder, "validator", "keystore.json"), "utf8"),
    );
    expect(keystore).toMatchObject({
      crypto: { kdf: { function: "scrypt" } },
      path: signingKeyPath(0),
    });
    const record = readKeyRecord(vault.store);
    expect(record).toMatchObject({
      pubkey: PUBKEY,
      origin: KeyOrigin.IMPORTED,
      slashingProtection: SlashingProtection.FILE,
      signingNotBeforeEpoch: null,
    });
    expect(readKeyState(vault.store, PUBKEY)).toBe(ValidatorKeyState.HELD);
    expect(readHoldReason(vault.store, PUBKEY)).toBe(HoldReason.IMPORTED);
    if (record === null) throw new Error("no record");
    const password = await loadPassword(vault.passwords, record);
    expect(password).not.toBe(USER_PASSWORD);
    expect(await decryptKeystore(keystore, password)).toEqual(SECRET);
    expect(
      await readFile(join(folder, "slashing_protection.json"), "utf8"),
    ).toBe(SLASHING);
  });

  it("keeps a key without a slashing file silent for 2 whole epochs", async () => {
    await importKey({ slashingJson: null });

    // Now is inside epoch 10, so epochs 11 and 12 are the first 2 whole ones.
    expect(readKeyRecord(vault.store)).toMatchObject({
      slashingProtection: SlashingProtection.CONFIRMED_NONE,
      signingNotBeforeEpoch: 13,
    });
  });

  it.each([
    ["a wrong password", { password: "no" }, "WRONG_PASSWORD"],
    ["a keystore that is not JSON", { keystoreJson: "{" }, "INVALID_INPUT"],
    ["another JSON file", { keystoreJson: "{}" }, "INVALID_INPUT"],
    [
      "a slashing file of another key",
      {
        slashingJson: exportableInterchange(null, {
          pubkey: `0x${randomBytes(48).toString("hex")}`,
          genesisValidatorsRoot: PARAMS.genesisValidatorsRoot,
        }),
      },
      "INVALID_SLASHING_FILE",
    ],
  ])("writes nothing for %s", async (_, over, code) => {
    await expect(importKey(over)).rejects.toMatchObject({ code });

    expect(await readdir(vault.nodeRoot)).toEqual([]);
    expect(readKeyRecord(vault.store)).toBeNull();
  });

  it("refuses the same or another key when there is one (N14)", async () => {
    await importKey();

    await expect(importKey()).rejects.toMatchObject({
      code: ValidatorKeyErrorCode.KEY_EXISTS,
    });
    expect(await readdir(join(vault.nodeRoot, "hold"))).toHaveLength(1);
  });

  const OTHER_KEY = `0x${"cd".repeat(48)}`;
  const otherRecord = (state: ValidatorKeyState): void => {
    writeKeyRecord(vault.store, {
      pubkey: OTHER_KEY,
      origin: KeyOrigin.CREATED,
      createdAtMs: 1,
      slashingProtection: SlashingProtection.NEW_KEY,
      signingNotBeforeEpoch: null,
      passwordStorage: PasswordStorage.FILE,
      encryptedPassword: null,
    });
    setKeyStates(vault.store, [OTHER_KEY], state);
  };

  it.each([ValidatorKeyState.MOVED_OUT, ValidatorKeyState.EXITED])(
    "takes a new key when the old one is %s (L13)",
    async (state) => {
      otherRecord(state);

      expect(await importKey()).toBe(PUBKEY);
      expect(readKeyRecord(vault.store)?.pubkey).toBe(PUBKEY);
      expect(readKeyState(vault.store, OTHER_KEY)).toBe(state);
    },
  );

  describe("bringing back a moved-out key (L13)", () => {
    const signed = (slot: number, targetEpoch: number): string =>
      JSON.stringify({
        metadata: {
          interchange_format_version: "5",
          genesis_validators_root: PARAMS.genesisValidatorsRoot,
        },
        data: [
          {
            pubkey: PUBKEY,
            signed_blocks: [{ slot: String(slot) }],
            signed_attestations: [
              { source_epoch: "0", target_epoch: String(targetEpoch) },
            ],
          },
        ],
      });

    beforeEach(async () => {
      await importKey();
      setKeyStates(vault.store, [PUBKEY], ValidatorKeyState.MOVED_OUT);
      const folder = await findHeldFolder(vault.nodeRoot, PUBKEY);
      await writeFolderSlashingFile(folder ?? "", signed(70, 2));
    });

    it.each([
      ["no file", null],
      ["an older block", signed(69, 2)],
      ["an older attestation", signed(70, 1)],
    ])("refuses it with %s", async (_, slashingJson) => {
      await expect(importKey({ slashingJson })).rejects.toMatchObject({
        code: ValidatorKeyErrorCode.NEEDS_NEWER_SLASHING,
      });
      expect(readKeyState(vault.store, PUBKEY)).toBe(
        ValidatorKeyState.MOVED_OUT,
      );
    });

    it("holds it again with a file at least as new", async () => {
      expect(await importKey({ slashingJson: signed(70, 2) })).toBe(PUBKEY);

      expect(readKeyState(vault.store, PUBKEY)).toBe(ValidatorKeyState.HELD);
    });
  });

  it.each([
    ValidatorKeyState.ACTIVE_HERE,
    ValidatorKeyState.HELD,
    ValidatorKeyState.BLOCKED,
  ])("refuses a new key while the old one is %s", async (state) => {
    otherRecord(state);

    await expect(importKey()).rejects.toMatchObject({
      code: ValidatorKeyErrorCode.KEY_EXISTS,
    });
  });
});
