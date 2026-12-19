import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PasswordStorage } from "../../bridge/validator-keys";
import {
  choosePasswordStorage,
  generatePassword,
  loadPassword,
  type PasswordStoreDeps,
  type SafeStorageLike,
  savePassword,
} from "./passwordStore";
import { ValidatorKeyErrorCode } from "./validatorKeyError";

type Backend = ReturnType<SafeStorageLike["getSelectedStorageBackend"]>;

/** Reversible stand-in for the OS keychain. */
function fakeSafe(isAvailable: boolean, backend: Backend): SafeStorageLike {
  const flip = (bytes: Buffer): Buffer => Buffer.from(bytes.map((b) => ~b));
  return {
    isEncryptionAvailable: () => isAvailable,
    getSelectedStorageBackend: () => backend,
    encryptString: (text) => flip(Buffer.from(text)),
    decryptString: (bytes) => flip(bytes).toString(),
  };
}

describe("password store (N8)", () => {
  let dir: string;
  const deps = (safe: SafeStorageLike): PasswordStoreDeps => ({
    safe,
    platform: "linux",
    filePath: join(dir, "validator-password"),
  });

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "cointmu-password-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it.each([
    ["linux", true, "gnome_libsecret", PasswordStorage.SAFE_STORAGE],
    ["linux", true, "kwallet6", PasswordStorage.SAFE_STORAGE],
    ["linux", true, "basic_text", PasswordStorage.FILE],
    ["linux", true, "unknown", PasswordStorage.FILE],
    ["linux", false, "gnome_libsecret", PasswordStorage.FILE],
    ["darwin", true, "unknown", PasswordStorage.SAFE_STORAGE],
    ["win32", true, "unknown", PasswordStorage.SAFE_STORAGE],
    ["darwin", false, "unknown", PasswordStorage.FILE],
  ] as const)(
    "on %s with encryption %s and %s uses %s",
    (platform, isAvailable, backend, expected) => {
      expect(
        choosePasswordStorage(fakeSafe(isAvailable, backend), platform),
      ).toBe(expected);
    },
  );

  it("keeps only the encrypted password with safeStorage", async () => {
    const store = deps(fakeSafe(true, "gnome_libsecret"));
    const password = generatePassword();

    const stored = await savePassword(store, password);

    expect(stored.passwordStorage).toBe(PasswordStorage.SAFE_STORAGE);
    expect(stored.encryptedPassword).not.toContain(password);
    expect(await readdir(dir)).toEqual([]);
    expect(await loadPassword(store, stored)).toBe(password);
  });

  it("makes the node folder, which light mode alone never creates", async () => {
    const filePath = join(dir, "node", "validator-password");
    const store = { ...deps(fakeSafe(true, "basic_text")), filePath };

    await expect(savePassword(store, "the password")).resolves.toEqual({
      passwordStorage: PasswordStorage.FILE,
      encryptedPassword: null,
    });

    expect(await readFile(filePath, "utf8")).toBe("the password");
  });

  it("falls back to a file only the user can read", async () => {
    const store = deps(fakeSafe(true, "basic_text"));
    const password = generatePassword();

    const stored = await savePassword(store, password);

    expect(stored).toEqual({
      passwordStorage: PasswordStorage.FILE,
      encryptedPassword: null,
    });
    expect(await readdir(dir)).toEqual(["validator-password"]);
    expect(await readFile(store.filePath, "utf8")).toBe(password);
    if (process.platform !== "win32") {
      expect((await stat(store.filePath)).mode & 0o777).toBe(0o600);
    }
    expect(await loadPassword(store, stored)).toBe(password);
  });

  it("says PASSWORD_UNAVAILABLE when the keychain refuses or the file is gone", async () => {
    const refusing = {
      ...fakeSafe(true, "gnome_libsecret"),
      decryptString: (): string => {
        throw new Error("keychain locked");
      },
    };

    await expect(
      loadPassword(deps(refusing), {
        passwordStorage: PasswordStorage.SAFE_STORAGE,
        encryptedPassword: "AAAA",
      }),
    ).rejects.toMatchObject({
      code: ValidatorKeyErrorCode.PASSWORD_UNAVAILABLE,
    });
    await expect(
      loadPassword(deps(fakeSafe(false, "unknown")), {
        passwordStorage: PasswordStorage.FILE,
        encryptedPassword: null,
      }),
    ).rejects.toMatchObject({
      code: ValidatorKeyErrorCode.PASSWORD_UNAVAILABLE,
    });
  });

  it("makes a new 32-byte password each time", () => {
    const password = generatePassword();

    expect(password).toMatch(/^[0-9a-f]{64}$/);
    expect(generatePassword()).not.toBe(password);
  });
});
