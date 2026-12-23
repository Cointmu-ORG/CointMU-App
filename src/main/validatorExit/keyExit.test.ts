import { rm } from "node:fs/promises";
import type { IKeystore } from "@chainsafe/bls-keystore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ValidatorKeyState } from "../../bridge/validator-keys";
import { DEVNET, type ChainParams } from "../network/networkProfiles";
import fixture from "../validatorKeys/fixtures/deposit-cli-v1.3.0.json";
import {
  writeActiveKeystore,
  writeHeldKeystore,
} from "../validatorKeys/keyFiles";
import {
  readExitSentMs,
  setKeyStates,
  writeKeyRecord,
} from "../validatorKeys/keyRecord";
import type { KeyVault } from "../validatorKeys/keyVault";
import {
  SCRYPT_TEST_TIMEOUT_MS,
  TEST_NOW_MS,
  temporaryVault,
} from "../validatorKeys/keyVault.fixtures";
import { savePassword } from "../validatorKeys/passwordStore";
import { ValidatorKeyError } from "../validatorKeys/validatorKeyError";
import { type KeyExitDeps, submitKeyExit } from "./keyExit";
import nimbus from "./fixtures/nimbus-exit-v26.11.2.json";

const PUBKEY = `0x${fixture.keystore.pubkey}`;
const KEYSTORE = fixture.keystore as IKeystore;
const EPOCH = 2000;
const EPOCH_MS = 32 * 6000;
const SUBJECT = {
  index: "77",
  pubkey: PUBKEY,
  withdrawalAddress: `0x${"11".repeat(20)}`,
};
const code = (value: string) => expect.objectContaining({ code: value });

describe("submitKeyExit", { timeout: SCRYPT_TEST_TIMEOUT_MS }, () => {
  let vault: KeyVault;
  let params: ChainParams | null;
  let deps: {
    readSubject: ReturnType<typeof vi.fn<KeyExitDeps["readSubject"]>>;
    confirm: ReturnType<typeof vi.fn<KeyExitDeps["confirm"]>>;
    broadcast: ReturnType<typeof vi.fn<KeyExitDeps["broadcast"]>>;
  };
  const submit = (index = "77"): Promise<void> =>
    submitKeyExit({ ...deps, vault, chainParams: () => params }, index);

  beforeEach(async () => {
    vault = await temporaryVault();
    const stored = await savePassword(vault.passwords, "throwaway-test-pw");
    writeKeyRecord(vault.store, {
      pubkey: PUBKEY,
      origin: "created",
      createdAtMs: TEST_NOW_MS,
      slashingProtection: "new-key",
      signingNotBeforeEpoch: null,
      ...stored,
    });
    setKeyStates(vault.store, [PUBKEY], ValidatorKeyState.ACTIVE_HERE);
    params = DEVNET.chainParams && {
      ...DEVNET.chainParams,
      beaconGenesisTime: (TEST_NOW_MS - EPOCH * EPOCH_MS) / 1000,
    };
    deps = {
      readSubject: vi.fn(async () => SUBJECT),
      confirm: vi.fn(async () => true),
      broadcast: vi.fn(async () => {}),
    };
  });
  afterEach(() => rm(vault.nodeRoot, { recursive: true, force: true }));

  it("confirms, sends the signed exit and stores when", async () => {
    await writeActiveKeystore(vault.nodeRoot, KEYSTORE);

    await submit();

    expect(deps.readSubject).toHaveBeenCalledWith(PUBKEY, EPOCH);
    expect(deps.confirm).toHaveBeenCalledWith(SUBJECT, null);
    expect(deps.broadcast).toHaveBeenCalledWith(nimbus.body);
    expect(readExitSentMs(vault.store, PUBKEY)).toBe(TEST_NOW_MS);
  });

  it("signs with a key that is on hold too", async () => {
    setKeyStates(vault.store, [PUBKEY], ValidatorKeyState.BLOCKED);
    await writeHeldKeystore(vault.nodeRoot, KEYSTORE, {
      nowMs: TEST_NOW_MS,
      slashingJson: null,
    });

    await submit();

    expect(deps.broadcast).toHaveBeenCalledWith(nimbus.body);
  });

  it("refuses another index before it asks", async () => {
    await expect(submit("78")).rejects.toThrow(code("EXIT_INDEX_MISMATCH"));

    expect(deps.confirm).not.toHaveBeenCalled();
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("sends nothing when the user declines", async () => {
    deps.confirm.mockResolvedValueOnce(false);

    await expect(submit()).rejects.toThrow(code("EXIT_DECLINED"));

    expect(deps.broadcast).not.toHaveBeenCalled();
    expect(readExitSentMs(vault.store, PUBKEY)).toBeNull();
  });

  it("does not count an exit no server took as sent", async () => {
    await writeActiveKeystore(vault.nodeRoot, KEYSTORE);
    deps.broadcast.mockRejectedValueOnce(
      new ValidatorKeyError("EXIT_REFUSED", "405"),
    );

    await expect(submit()).rejects.toThrow(code("EXIT_REFUSED"));

    expect(readExitSentMs(vault.store, PUBKEY)).toBeNull();
  });

  it("passes on why the chain check refused", async () => {
    deps.readSubject.mockRejectedValueOnce(
      new ValidatorKeyError("EXIT_TOO_EARLY", "young"),
    );

    await expect(submit()).rejects.toThrow(code("EXIT_TOO_EARLY"));
    expect(deps.confirm).not.toHaveBeenCalled();
  });

  it("refuses without a keystore, a key or a beacon chain", async () => {
    await expect(submit()).rejects.toThrow(code("NO_KEY"));
    vault.store.set("validator.key", null);
    await expect(submit()).rejects.toThrow(code("NO_KEY"));
    params = null;
    await expect(submit()).rejects.toThrow(code("UNSUPPORTED_NETWORK"));
    expect(deps.broadcast).not.toHaveBeenCalled();
  });
});
