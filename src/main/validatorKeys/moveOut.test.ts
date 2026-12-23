import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { create } from "@chainsafe/bls-keystore";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { ValidatorKeyState } from "../../bridge/validator-keys";
import type { KeymanagerClient } from "../nimbus/keymanagerClient";
import type { ChainParams } from "../network/networkProfiles";
import { importValidatorKey } from "./importKey";
import { findHeldFolder, returnHeldKeystore } from "./keyFiles";
import { readKeyState, setKeyStates, setLastRunEndMs } from "./keyRecord";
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
import { moveOut, type MoveOutDeps } from "./moveOut";
import { exportableInterchange } from "./slashingInterchange";

const USER_PASSWORD = "the keystore password";
const NEW_PASSWORD = "a new password";
const ROOT = `0x${"4c".repeat(32)}`;
const PARAMS: ChainParams = {
  genesisValidatorsRoot: ROOT,
  genesisForkVersion: "0x10000000",
  capellaForkVersion: "0x40000000",
  beaconGenesisTime: 0,
  slotDurationMs: 6000,
  depositContract: { address: `0x${"00".repeat(20)}`, block: 0 },
};
const SECRET = deriveSigningKey(generateValidatorMnemonic(), 0);
const PUBKEY = `0x${Buffer.from(publicKeyOf(SECRET)).toString("hex")}`;
const SHORT = PUBKEY.slice(0, 10);
const signedAt = (slot: number): string =>
  JSON.stringify({
    metadata: {
      interchange_format_version: "5",
      genesis_validators_root: ROOT,
    },
    data: [
      {
        pubkey: PUBKEY,
        signed_blocks: [{ slot: String(slot) }],
        signed_attestations: [],
      },
    ],
  });
const FROM_NIMBUS = exportableInterchange(signedAt(70), {
  pubkey: PUBKEY,
  genesisValidatorsRoot: ROOT,
});

describe("moveOut", { timeout: SCRYPT_TEST_TIMEOUT_MS }, () => {
  let keystoreJson: string;
  let vault: KeyVault;
  let target: string;
  let api: { [K in keyof KeymanagerClient]: ReturnType<typeof vi.fn> };
  let listed: string[];
  let steps: string[];
  let isStarting: boolean;
  let picked: string | null;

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
    let clockMs = TEST_NOW_MS;
    // Each hold folder is named by the time; a real clock moves on.
    vault = { ...(await temporaryVault()), now: () => (clockMs += 1) };
    target = join(vault.nodeRoot, "usb");
    await mkdir(target);
    listed = [PUBKEY];
    steps = [];
    isStarting = false;
    picked = target;
    api = {
      listKeystores: vi.fn(async () => listed),
      deleteKeystores: vi.fn(async () => {
        steps.push(`delete while ${readKeyState(vault.store, PUBKEY)}`);
        listed = [];
        return {
          data: [{ status: "deleted", message: "" }],
          slashing_protection: FROM_NIMBUS,
        };
      }),
      getFeeRecipient: vi.fn(),
      setFeeRecipient: vi.fn(),
    };
    await importValidatorKey(vault, PARAMS, {
      keystoreJson,
      password: USER_PASSWORD,
      slashingJson: null,
    });
    const folder = await findHeldFolder(vault.nodeRoot, PUBKEY);
    if (folder === null) throw new Error("import held no key");
    await returnHeldKeystore(vault.nodeRoot, folder, PUBKEY);
    setKeyStates(vault.store, [PUBKEY], ValidatorKeyState.ACTIVE_HERE);
    setLastRunEndMs(vault.store, [PUBKEY], 1);
  });
  afterEach(() => rm(vault.nodeRoot, { recursive: true, force: true }));

  function deps(over: Partial<MoveOutDeps> = {}): MoveOutDeps {
    return {
      vault,
      slashing: {
        nodeRoot: vault.nodeRoot,
        networkDir: "/chain-config/devnet",
        genesisValidatorsRoot: ROOT,
        runNimbus: async (args) => {
          steps.push("slashingdb export");
          await writeFile(args.at(-1) ?? "", signedAt(70));
        },
      },
      api: api as unknown as KeymanagerClient,
      isStarting: () => isStarting,
      pickFolder: async () => {
        steps.push(`pick while ${readKeyState(vault.store, PUBKEY)}`);
        return picked;
      },
      ...over,
    };
  }

  const validators = (): Promise<string[]> =>
    readdir(join(vault.nodeRoot, "nimbus", "validators"));
  const written = (name: string): Promise<string> =>
    readFile(join(target, `${name}-${SHORT}.json`), "utf8");

  it("takes the key out of Nimbus, marks it, holds it, then writes both files", async () => {
    expect(await moveOut(deps(), NEW_PASSWORD)).toBe(true);

    expect(steps).toEqual(["delete while active-here", "pick while moved-out"]);
    expect(await validators()).toEqual([]);
    const held = await findHeldFolder(vault.nodeRoot, PUBKEY);
    expect(
      await readFile(join(held ?? "", "slashing_protection.json"), "utf8"),
    ).toBe(FROM_NIMBUS);
    expect(await written("slashing_protection")).toBe(FROM_NIMBUS);
    const keystore: unknown = JSON.parse(await written("keystore"));
    expect(await decryptKeystore(keystore, NEW_PASSWORD)).toEqual(SECRET);
  });

  it("changes nothing when Nimbus refuses the delete", async () => {
    api.deleteKeystores.mockResolvedValue({
      data: [{ status: "error", message: "busy" }],
      slashing_protection: FROM_NIMBUS,
    });

    await expect(moveOut(deps(), NEW_PASSWORD)).rejects.toMatchObject({
      code: "MOVE_OUT_FAILED",
    });

    expect(readKeyState(vault.store, PUBKEY)).toBe(
      ValidatorKeyState.ACTIVE_HERE,
    );
    expect(await validators()).toEqual([PUBKEY]);
  });

  it("accepts a key Nimbus had not activated", async () => {
    api.deleteKeystores.mockResolvedValue({
      data: [{ status: "not_active", message: "" }],
      slashing_protection: FROM_NIMBUS,
    });

    expect(await moveOut(deps(), NEW_PASSWORD)).toBe(true);
  });

  it("refuses while the keymanager does not answer, so the key cannot keep signing here", async () => {
    api.listKeystores.mockRejectedValue(new Error("ECONNREFUSED"));

    await expect(moveOut(deps(), NEW_PASSWORD)).rejects.toMatchObject({
      code: "MOVE_OUT_FAILED",
    });
    expect(readKeyState(vault.store, PUBKEY)).toBe(
      ValidatorKeyState.ACTIVE_HERE,
    );
  });

  it("exports with slashingdb when Nimbus does not run", async () => {
    const validatorsDir = join(vault.nodeRoot, "nimbus", "validators");
    await writeFile(join(validatorsDir, "slashing_protection.sqlite3"), "db");

    expect(await moveOut(deps({ api: null }), NEW_PASSWORD)).toBe(true);

    expect(steps[0]).toBe("slashingdb export");
    expect(JSON.parse(await written("slashing_protection"))).toEqual(
      JSON.parse(FROM_NIMBUS),
    );
  });

  it("deletes the key again when Nimbus loaded it during the move", async () => {
    api.listKeystores.mockResolvedValueOnce([]).mockResolvedValue([PUBKEY]);
    const validatorsDir = join(vault.nodeRoot, "nimbus", "validators");
    await writeFile(join(validatorsDir, "slashing_protection.sqlite3"), "db");

    await moveOut(deps(), NEW_PASSWORD);

    expect(api.deleteKeystores).toHaveBeenCalledOnce();
    expect(await written("slashing_protection")).toBe(FROM_NIMBUS);
  });

  it("writes the files again from hold/ for a moved-out key", async () => {
    await moveOut(deps(), NEW_PASSWORD);
    target = join(vault.nodeRoot, "second");
    await mkdir(target);
    picked = target;
    steps = [];

    expect(await moveOut(deps(), NEW_PASSWORD)).toBe(true);

    expect(steps).toEqual(["pick while moved-out"]);
    expect(await written("slashing_protection")).toBe(FROM_NIMBUS);
  });

  it("keeps the key held when the user closes the folder dialog", async () => {
    picked = null;

    expect(await moveOut(deps(), NEW_PASSWORD)).toBe(false);

    expect(readKeyState(vault.store, PUBKEY)).toBe(ValidatorKeyState.MOVED_OUT);
    expect(await findHeldFolder(vault.nodeRoot, PUBKEY)).not.toBeNull();
  });

  it("never writes over a file in the folder", async () => {
    await writeFile(join(target, `keystore-${SHORT}.json`), "mine");

    await expect(moveOut(deps(), NEW_PASSWORD)).rejects.toMatchObject({
      code: "FILE_EXISTS",
    });

    expect(await written("keystore")).toBe("mine");
    expect(await readdir(target)).toEqual([`keystore-${SHORT}.json`]);
  });

  it("refuses while a full start runs", async () => {
    isStarting = true;

    await expect(moveOut(deps(), NEW_PASSWORD)).rejects.toMatchObject({
      code: "NODE_STARTING",
    });
    expect(api.listKeystores).not.toHaveBeenCalled();
  });

  it("refuses a password shorter than 8 characters", async () => {
    await expect(moveOut(deps(), "1234567")).rejects.toMatchObject({
      code: "PASSWORD_TOO_SHORT",
    });
    expect(readKeyState(vault.store, PUBKEY)).toBe(
      ValidatorKeyState.ACTIVE_HERE,
    );
  });
});
