import { create } from "@chainsafe/bls-keystore";
import { beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "./fixtures/deposit-cli-v1.3.0.json";
import {
  createVerifiedKeystore,
  decryptKeystore,
  publicKeyOf,
} from "./keystore";
import { ValidatorKeyErrorCode } from "./validatorKeyError";

/** Every secret key the library decrypted, to see that it was zeroed. */
const decryptedSecrets = vi.hoisted((): Uint8Array[] => []);
vi.mock("@chainsafe/bls-keystore", async (importOriginal) => {
  const library =
    await importOriginal<typeof import("@chainsafe/bls-keystore")>();
  const decrypt: typeof library.decrypt = async (...args) => {
    const secret = await library.decrypt(...args);
    decryptedSecrets.push(secret);
    return secret;
  };
  return { ...library, decrypt };
});

beforeEach(() => {
  decryptedSecrets.length = 0;
});

// scrypt with n = 262144 takes about a second per call.
const SCRYPT_TEST_TIMEOUT_MS = 30_000;

// Official EIP-2335 test vectors (ethereum/ERCs ERCS/erc-2335.md).
const EIP_2335_PASSWORD = "𝔱𝔢𝔰𝔱𝔭𝔞𝔰𝔰𝔴𝔬𝔯𝔡🔑";
const EIP_2335_SECRET =
  "000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f";
const EIP_2335_PUBKEY =
  "9612d7a727c9d0a22e185a1c768478dfe919cada9266988cb32359c11f2b7b27f4ae4040902382ae2910c15e2b420d07";
const EIP_2335_SALT =
  "d4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3";
const EIP_2335_IV = "264daa3f303d7259501c93d997d84fe6";

const SCRYPT_VECTOR = {
  crypto: {
    kdf: {
      function: "scrypt",
      params: { dklen: 32, n: 262144, p: 1, r: 8, salt: EIP_2335_SALT },
      message: "",
    },
    checksum: {
      function: "sha256",
      params: {},
      message:
        "d2217fe5f3e9a1e34581ef8a78f7c9928e436d36dacc5e846690a5581e8ea484",
    },
    cipher: {
      function: "aes-128-ctr",
      params: { iv: EIP_2335_IV },
      message:
        "06ae90d55fe0a6e9c5c3bc5b170827b2e5cce3929ed3f116c2811e6366dfe20f",
    },
  },
  description: "This is a test keystore that uses scrypt to secure the secret.",
  pubkey: EIP_2335_PUBKEY,
  path: "m/12381/60/3141592653/589793238",
  uuid: "1d85ae20-35c5-4611-98e8-aa14a633906f",
  version: 4,
};

const PBKDF2_VECTOR = {
  crypto: {
    kdf: {
      function: "pbkdf2",
      params: {
        dklen: 32,
        c: 262144,
        prf: "hmac-sha256",
        salt: EIP_2335_SALT,
      },
      message: "",
    },
    checksum: {
      function: "sha256",
      params: {},
      message:
        "8a9f5d9912ed7e75ea794bc5a89bca5f193721d30868ade6f73043c6ea6febf1",
    },
    cipher: {
      function: "aes-128-ctr",
      params: { iv: EIP_2335_IV },
      message:
        "cee03fde2af33149775b7223e7845e4fb2c8ae1792e5f99fe9ecf474cc8c16ad",
    },
  },
  description: "This is a test keystore that uses PBKDF2 to secure the secret.",
  pubkey: EIP_2335_PUBKEY,
  path: "m/12381/60/0/0",
  uuid: "64625def-3331-4eea-ab6f-782f3ed16a83",
  version: 4,
};

const SECRET = Buffer.from(EIP_2335_SECRET, "hex");
// Throwaway test secret, different from SECRET.
const OTHER_SECRET = Buffer.from(
  "1000000000000000000000000000000000000000000000000000000000000001",
  "hex",
);
const PASSWORD = "throwaway-test-pw";
const PATH = "m/12381/3600/0/0/0";

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

describe("decryptKeystore", { timeout: SCRYPT_TEST_TIMEOUT_MS }, () => {
  it.each([
    ["scrypt", SCRYPT_VECTOR],
    ["PBKDF2", PBKDF2_VECTOR],
  ])("decrypts the EIP-2335 %s vector", async (_kdf, vector) => {
    const secret = await decryptKeystore(vector, EIP_2335_PASSWORD);
    expect(hex(secret)).toBe(EIP_2335_SECRET);
  });

  it("decrypts the ethstaker-deposit-cli keystore", async () => {
    const secret = await decryptKeystore(fixture.keystore, PASSWORD);
    expect(hex(publicKeyOf(secret))).toBe(fixture.keystore.pubkey);
  });

  it("refuses a wrong password", async () => {
    await expect(decryptKeystore(PBKDF2_VECTOR, "wrong")).rejects.toThrow(
      expect.objectContaining({ code: ValidatorKeyErrorCode.WRONG_PASSWORD }),
    );
  });

  it("refuses a keystore whose pubkey is not its secret's", async () => {
    const lying = { ...PBKDF2_VECTOR, pubkey: hex(publicKeyOf(OTHER_SECRET)) };
    await expect(decryptKeystore(lying, EIP_2335_PASSWORD)).rejects.toThrow(
      expect.objectContaining({
        code: ValidatorKeyErrorCode.KEYSTORE_MISMATCH,
      }),
    );
    expect(decryptedSecrets.map(hex)).toEqual(["00".repeat(32)]);
  });

  it("refuses something that is not a keystore", async () => {
    await expect(decryptKeystore({ version: 4 }, PASSWORD)).rejects.toThrow(
      expect.objectContaining({ code: ValidatorKeyErrorCode.INVALID_INPUT }),
    );
  });
});

describe("createVerifiedKeystore", { timeout: SCRYPT_TEST_TIMEOUT_MS }, () => {
  it("writes scrypt with the pinned parameters and a random salt", async () => {
    const keystore = await createVerifiedKeystore({
      secret: SECRET,
      password: PASSWORD,
      path: PATH,
    });
    const { function: kdf, params } = keystore.crypto.kdf;
    expect(kdf).toBe("scrypt");
    expect(params).toEqual({
      n: 262144,
      r: 8,
      p: 1,
      dklen: 32,
      salt: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(keystore.pubkey).toBe(EIP_2335_PUBKEY);
    expect(keystore.path).toBe(PATH);
    expect(hex(await decryptKeystore(keystore, PASSWORD))).toBe(
      EIP_2335_SECRET,
    );
  });

  it("zeroes the copy of the secret that its check decrypts", async () => {
    await createVerifiedKeystore({
      secret: SECRET,
      password: PASSWORD,
      path: PATH,
    });

    expect(decryptedSecrets.map(hex)).toEqual(["00".repeat(32)]);
    expect(hex(SECRET)).toBe(EIP_2335_SECRET);
  });

  it("refuses a library result with another public key", async () => {
    const wrongPubkey: typeof create = (password, secret, _pubkey, ...rest) =>
      create(password, secret, publicKeyOf(OTHER_SECRET), ...rest);
    await expect(
      createVerifiedKeystore(
        { secret: SECRET, password: PASSWORD, path: PATH },
        { create: wrongPubkey },
      ),
    ).rejects.toThrow(
      expect.objectContaining({
        code: ValidatorKeyErrorCode.KEYSTORE_MISMATCH,
      }),
    );
  });

  it("refuses a consistent library result for another key", async () => {
    const wrongSecret: typeof create = (password, _secret, _pubkey, ...rest) =>
      create(password, OTHER_SECRET, publicKeyOf(OTHER_SECRET), ...rest);
    await expect(
      createVerifiedKeystore(
        { secret: SECRET, password: PASSWORD, path: PATH },
        { create: wrongSecret },
      ),
    ).rejects.toThrow(
      expect.objectContaining({
        code: ValidatorKeyErrorCode.KEYSTORE_MISMATCH,
      }),
    );
  });

  it("refuses a secret that is not a BLS secret key", async () => {
    await expect(
      createVerifiedKeystore({
        secret: new Uint8Array(32),
        password: PASSWORD,
        path: PATH,
      }),
    ).rejects.toThrow(
      expect.objectContaining({ code: ValidatorKeyErrorCode.INVALID_INPUT }),
    );
  });
});
