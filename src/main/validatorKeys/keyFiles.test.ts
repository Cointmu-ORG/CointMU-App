import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IKeystore } from "@chainsafe/bls-keystore";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  removePasswordFiles,
  writeActiveKeystore,
  writeHeldKeystore,
  writePasswordFile,
} from "./keyFiles";
import { ValidatorKeyErrorCode } from "./validatorKeyError";

const PUBKEY_HEX = "ab".repeat(48);
const PUBKEY = `0x${PUBKEY_HEX}`;
const KEYSTORE = { version: 4, pubkey: PUBKEY_HEX } as unknown as IKeystore;
const NOW_MS = 1_700_000_000_000;
const IS_POSIX = process.platform !== "win32";

describe("validator key files", () => {
  let root: string;
  const modeOf = async (...path: string[]): Promise<number> =>
    (await stat(join(root, ...path))).mode & 0o777;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "cointmu-keyfiles-"));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("writes an active keystore where Nimbus loads it, for the owner only", async () => {
    await writeActiveKeystore(root, KEYSTORE);

    const folder = ["nimbus", "validators", PUBKEY];
    expect(await readdir(join(root, ...folder))).toEqual(["keystore.json"]);
    const text = await readFile(join(root, ...folder, "keystore.json"), "utf8");
    expect(JSON.parse(text)).toEqual(KEYSTORE);
    if (IS_POSIX) {
      expect(await modeOf("nimbus")).toBe(0o700);
      expect(await modeOf("nimbus", "validators")).toBe(0o700);
      expect(await modeOf(...folder)).toBe(0o700);
      expect(await modeOf(...folder, "keystore.json")).toBe(0o600);
    }
  });

  it("never overwrites a keystore", async () => {
    await writeActiveKeystore(root, KEYSTORE);

    await expect(writeActiveKeystore(root, KEYSTORE)).rejects.toMatchObject({
      code: ValidatorKeyErrorCode.KEY_EXISTS,
    });
  });

  it("keeps an imported keystore and its slashing file in hold, not in validators", async () => {
    await writeHeldKeystore(root, KEYSTORE, {
      nowMs: NOW_MS,
      slashingJson: "{}",
    });

    const folder = join(root, "hold", `${PUBKEY}-${NOW_MS}`);
    expect((await readdir(folder)).sort()).toEqual([
      "slashing_protection.json",
      "validator",
    ]);
    expect(await readdir(join(folder, "validator"))).toEqual(["keystore.json"]);
    await expect(readdir(join(root, "nimbus"))).rejects.toThrow("ENOENT");
  });

  it("writes no slashing file when there is none", async () => {
    await writeHeldKeystore(root, KEYSTORE, {
      nowMs: NOW_MS,
      slashingJson: null,
    });

    expect(await readdir(join(root, "hold", `${PUBKEY}-${NOW_MS}`))).toEqual([
      "validator",
    ]);
  });

  it("removes the key's password and its half-written copy, nobody else's", async () => {
    const other = `0x${"cd".repeat(48)}`;
    const secrets = join(root, "nimbus", "secrets");
    await writePasswordFile(root, other, "the only copy");
    await writePasswordFile(root, PUBKEY, "secret");
    await writeFile(join(secrets, `${PUBKEY}.tmp`), "sec");

    expect(await removePasswordFiles(root, PUBKEY)).toBe(2);

    expect(await readdir(secrets)).toEqual([other]);
  });

  it("writes the password file for the owner only", async () => {
    await writePasswordFile(root, PUBKEY, "secret");
    const secrets = join(root, "nimbus", "secrets");
    expect(await readdir(secrets)).toEqual([PUBKEY]);
    expect(await readFile(join(secrets, PUBKEY), "utf8")).toBe("secret");
    if (IS_POSIX) {
      expect(await modeOf("nimbus", "secrets")).toBe(0o700);
      expect(await modeOf("nimbus", "secrets", PUBKEY)).toBe(0o600);
    }
  });

  it("removes nothing when there is no secrets folder", async () => {
    expect(await removePasswordFiles(root, PUBKEY)).toBe(0);
  });

  it.each(["../../x", "0xabcd", PUBKEY_HEX])(
    "refuses %s as a file name",
    async (name) => {
      await expect(
        writePasswordFile(root, name, "secret"),
      ).rejects.toMatchObject({ code: ValidatorKeyErrorCode.INVALID_INPUT });
    },
  );
});
