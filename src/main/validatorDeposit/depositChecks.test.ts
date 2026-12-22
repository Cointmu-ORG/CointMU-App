import { ssz } from "@lodestar/types";
import { describe, expect, it } from "vitest";
import { WithdrawalKind } from "../../bridge/validator-deposit";
import {
  buildDepositData,
  type DepositDataJson,
  WithdrawalPrefix,
  withdrawalCredentials,
} from "../validatorKeys/depositData";
import fixture from "../validatorKeys/fixtures/deposit-cli-v1.3.0.json";
import { deriveSigningKey } from "../validatorKeys/mnemonic";
import { checkDepositData, type ExpectedDeposit } from "./depositChecks";

// Throwaway inputs the fixture was made with (see its comment).
const MNEMONIC = `${"abandon ".repeat(23)}art`;
const ADDRESS = "0x1111111111111111111111111111111111111111";
const GOOD: DepositDataJson = fixture.depositData["0x01"];
const EXPECTED: ExpectedDeposit = {
  pubkey: `0x${fixture.keystore.pubkey}`,
  kind: WithdrawalKind.SWEEP,
  withdrawalAddress: ADDRESS,
  forkVersion: "0xc0de0000",
};

const failure = (check: string) =>
  expect.objectContaining({
    code: "DEPOSIT_DATA_INVALID",
    message: expect.stringContaining(check),
  });

const bytes = (hex: string): Uint8Array => Buffer.from(hex, "hex");

/** A deposit whose roots fit its content, so only the content can fail. */
function withRoots(changed: Partial<DepositDataJson>): DepositDataJson {
  const data = { ...GOOD, ...changed };
  const message = {
    pubkey: bytes(data.pubkey),
    withdrawalCredentials: bytes(data.withdrawal_credentials),
    amount: data.amount,
  };
  const signature = bytes(data.signature);
  const root = (value: Uint8Array): string =>
    Buffer.from(value).toString("hex");
  return {
    ...data,
    deposit_message_root: root(ssz.phase0.DepositMessage.hashTreeRoot(message)),
    deposit_data_root: root(
      ssz.phase0.DepositData.hashTreeRoot({ ...message, signature }),
    ),
  };
}

describe("checkDepositData", () => {
  it("accepts what ethstaker-deposit-cli made, for both credentials", () => {
    expect(() => checkDepositData(GOOD, EXPECTED)).not.toThrow();
    expect(() =>
      checkDepositData(fixture.depositData["0x02"], {
        ...EXPECTED,
        kind: WithdrawalKind.COMPOUNDING,
      }),
    ).not.toThrow();
  });

  it("1: refuses another public key than the keystore's", () => {
    const expected = { ...EXPECTED, pubkey: `0x${"ab".repeat(48)}` };

    expect(() => checkDepositData(GOOD, expected)).toThrow(failure("pubkey"));
  });

  it.each([
    ["another wallet", { withdrawalAddress: `0x${"22".repeat(20)}` }],
    ["0x01 where 0x02 was chosen", { kind: WithdrawalKind.COMPOUNDING }],
  ])("2: refuses credentials of %s", (_case, change) => {
    expect(() => checkDepositData(GOOD, { ...EXPECTED, ...change })).toThrow(
      failure("withdrawal_credentials"),
    );
  });

  it("3: refuses an amount other than 32 CMU", () => {
    const data = withRoots({ amount: 31_000_000_000 });

    expect(() => checkDepositData(data, EXPECTED)).toThrow(failure("amount"));
  });

  it("4: refuses another network's genesis fork version", () => {
    const expected = { ...EXPECTED, forkVersion: "0x10000000" };

    expect(() => checkDepositData(GOOD, expected)).toThrow(
      failure("fork_version"),
    );
  });

  it.each(["deposit_message_root", "deposit_data_root"] as const)(
    "5: refuses a wrong %s",
    (field) => {
      const data = { ...GOOD, [field]: "00".repeat(32) };

      expect(() => checkDepositData(data, EXPECTED)).toThrow(failure(field));
    },
  );

  it("6: refuses a signature made for another network", () => {
    const signed = buildDepositData({
      secret: deriveSigningKey(MNEMONIC, 0),
      withdrawalCredentials: withdrawalCredentials(
        WithdrawalPrefix.EXECUTION,
        ADDRESS,
      ),
      forkVersion: bytes("10000000"),
    });

    expect(() =>
      checkDepositData({ ...signed, fork_version: "c0de0000" }, EXPECTED),
    ).toThrow(failure("signature"));
  });

  it("6: refuses bytes that are no signature", () => {
    const data = withRoots({ signature: "00".repeat(96) });

    expect(() => checkDepositData(data, EXPECTED)).toThrow(
      failure("signature"),
    );
  });
});
