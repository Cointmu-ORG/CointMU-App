// bls-keygen accepts only 5-level EIP-2334 paths, so the single-index child
// vectors call bls-hd-key, the derivation bls-keygen runs for each level.
import { deriveChildSK } from "@chainsafe/bls-hd-key";
import { deriveKeyFromEntropy } from "@chainsafe/bls-keygen";
import { SecretKey } from "@chainsafe/blst";
import { describe, expect, it } from "vitest";
import {
  deriveSigningKey,
  generateValidatorMnemonic,
  signingKeyPath,
} from "./mnemonic";
import { ValidatorKeyErrorCode } from "./validatorKeyError";

// Official EIP-2333 test cases (ethereum/ERCs ERCS/erc-2333.md).
const EIP_2333_CASES = [
  {
    seed: "c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04",
    masterSk:
      6083874454709270928345386274498605044986640685124978867557563392430687146096n,
    childIndex: 0,
    childSk:
      20397789859736650942317412262472558107875392172444076792671091975210932703118n,
  },
  {
    seed: "3141592653589793238462643383279502884197169399375105820974944592",
    masterSk:
      29757020647961307431480504535336562678282505419141012933316116377660817309383n,
    childIndex: 3141592653,
    childSk:
      25457201688850691947727629385191704516744796114925897962676248250929345014287n,
  },
  {
    seed: "0099FF991111002299DD7744EE3355BBDD8844115566CC55663355668888CC00",
    masterSk:
      27580842291869792442942448775674722299803720648445448686099262467207037398656n,
    childIndex: 4294967295,
    childSk:
      29358610794459428860402234341874281240803786294062035874021252734817515685787n,
  },
  {
    seed: "d4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3",
    masterSk:
      19022158461524446591288038168518313374041767046816487870552872741050760015818n,
    childIndex: 42,
    childSk:
      31372231650479070279774297061823572166496564838472787488249775572789064611981n,
  },
];

// Throwaway test mnemonic (all-zero entropy). ethstaker-deposit-cli v1.3.0
// derives this signing public key from it at index 0.
const THROWAWAY_MNEMONIC = `${"abandon ".repeat(23)}art`;
const THROWAWAY_PUBKEY_0 =
  "b384f767d964e100c8a9b21018d08c25ffebae268b3ab6d610353897541971726dbfc3c7463884c68a531515aab94c87";
const MNEMONIC_WORDS = 24;

function toBigInt(bytes: Uint8Array): bigint {
  return BigInt(`0x${Buffer.from(bytes).toString("hex")}`);
}

describe("EIP-2333 derivation of the pinned libraries", () => {
  it.each(EIP_2333_CASES)(
    "derives master and child keys from seed $seed",
    ({ seed, masterSk, childIndex, childSk }) => {
      const master = deriveKeyFromEntropy(Buffer.from(seed, "hex"));
      expect(toBigInt(master)).toBe(masterSk);
      expect(toBigInt(deriveChildSK(master, childIndex))).toBe(childSk);
    },
  );
});

describe("signingKeyPath", () => {
  it("follows EIP-2334 m/12381/3600/i/0/0", () => {
    expect(signingKeyPath(0)).toBe("m/12381/3600/0/0/0");
    expect(signingKeyPath(7)).toBe("m/12381/3600/7/0/0");
  });

  it.each([-1, 1.5, Number.NaN])("refuses index %s", (index) => {
    expect(() => signingKeyPath(index)).toThrow(
      expect.objectContaining({ code: ValidatorKeyErrorCode.INVALID_INPUT }),
    );
  });
});

describe("generateValidatorMnemonic", () => {
  it("returns 24 words, different each call", () => {
    const first = generateValidatorMnemonic();
    expect(first.split(" ")).toHaveLength(MNEMONIC_WORDS);
    expect(generateValidatorMnemonic()).not.toBe(first);
  });

  it("returns a phrase the signing-key derivation accepts", () => {
    expect(deriveSigningKey(generateValidatorMnemonic(), 0)).toHaveLength(32);
  });
});

describe("deriveSigningKey", () => {
  it("matches the key ethstaker-deposit-cli derives at index 0", () => {
    const secret = deriveSigningKey(THROWAWAY_MNEMONIC, 0);
    expect(SecretKey.fromBytes(secret).toPublicKey().toHex()).toBe(
      `0x${THROWAWAY_PUBKEY_0}`,
    );
  });

  it("refuses a mnemonic with a bad checksum", () => {
    expect(() => deriveSigningKey("abandon ".repeat(24).trim(), 0)).toThrow(
      expect.objectContaining({ code: ValidatorKeyErrorCode.INVALID_MNEMONIC }),
    );
  });

  it("refuses a valid 12-word mnemonic (N7: 24 words)", () => {
    const twelveWords = `${"abandon ".repeat(11)}about`;
    expect(() => deriveSigningKey(twelveWords, 0)).toThrow(
      expect.objectContaining({ code: ValidatorKeyErrorCode.INVALID_MNEMONIC }),
    );
  });
});
