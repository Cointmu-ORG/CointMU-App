import { describe, expect, it } from "vitest";
import {
  buildDepositData,
  WithdrawalPrefix,
  withdrawalCredentials,
} from "./depositData";
import fixture from "./fixtures/deposit-cli-v1.3.0.json";
import { deriveSigningKey } from "./mnemonic";
import { ValidatorKeyErrorCode } from "./validatorKeyError";

// Throwaway inputs the fixture was made with (see its comment).
const THROWAWAY_MNEMONIC = `${"abandon ".repeat(23)}art`;
const ADDRESS = "0x1111111111111111111111111111111111111111";
const FORK_VERSION = Buffer.from(
  fixture.depositData["0x01"].fork_version,
  "hex",
);

const invalidInput = expect.objectContaining({
  code: ValidatorKeyErrorCode.INVALID_INPUT,
});

describe("withdrawalCredentials", () => {
  it("puts the prefix, 11 zero bytes and the address", () => {
    const credentials = withdrawalCredentials(
      WithdrawalPrefix.COMPOUNDING,
      ADDRESS,
    );
    expect(Buffer.from(credentials).toString("hex")).toBe(
      `020000000000000000000000${ADDRESS.slice(2)}`,
    );
  });

  it.each([
    ["19 bytes", "0x11111111111111111111111111111111111111"],
    ["not hex", "0x111111111111111111111111111111111111111g"],
    ["a bad checksum", "0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAa"],
  ])("refuses an address with %s", (_case, address) => {
    expect(() =>
      withdrawalCredentials(WithdrawalPrefix.EXECUTION, address),
    ).toThrow(invalidInput);
  });
});

describe("buildDepositData", () => {
  const secret = deriveSigningKey(THROWAWAY_MNEMONIC, 0);

  it.each([
    ["0x01", WithdrawalPrefix.EXECUTION],
    ["0x02", WithdrawalPrefix.COMPOUNDING],
  ] as const)(
    "reproduces ethstaker-deposit-cli for %s credentials",
    (kind, prefix) => {
      const data = buildDepositData({
        secret,
        withdrawalCredentials: withdrawalCredentials(prefix, ADDRESS),
        forkVersion: FORK_VERSION,
      });
      expect(data).toEqual(fixture.depositData[kind]);
    },
  );

  it("refuses a fork version that is not 4 bytes", () => {
    expect(() =>
      buildDepositData({
        secret,
        withdrawalCredentials: withdrawalCredentials(
          WithdrawalPrefix.EXECUTION,
          ADDRESS,
        ),
        forkVersion: new Uint8Array(3),
      }),
    ).toThrow(invalidInput);
  });

  it("refuses withdrawal credentials that are not 32 bytes", () => {
    expect(() =>
      buildDepositData({
        secret,
        withdrawalCredentials: new Uint8Array(31),
        forkVersion: FORK_VERSION,
      }),
    ).toThrow(invalidInput);
  });
});
