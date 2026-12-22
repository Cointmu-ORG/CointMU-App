import { describe, expect, it } from "vitest";
import { Interface } from "ethers";
import { decodeDepositCalldata } from "./deposit-calldata.js";

const ABI = new Interface([
  "function deposit(bytes pubkey, bytes withdrawal_credentials, bytes signature, bytes32 deposit_data_root) payable",
]);
const PUBKEY = `0x${"ab".repeat(48)}`;
const CREDENTIALS = `0x01${"00".repeat(11)}${"11".repeat(20)}`;
const SIGNATURE = `0x${"cd".repeat(96)}`;
const ROOT = `0x${"ef".repeat(32)}`;
const encode = (pubkey, credentials, signature) =>
  ABI.encodeFunctionData("deposit", [pubkey, credentials, signature, ROOT]);
const DATA = encode(PUBKEY, CREDENTIALS, SIGNATURE);

describe("decodeDepositCalldata", () => {
  it("reads the validator key and the withdrawal credentials", () => {
    const expected = { pubkey: PUBKEY, withdrawalCredentials: CREDENTIALS };
    expect(decodeDepositCalldata(DATA)).toEqual(expected);
    expect(decodeDepositCalldata(`0x${DATA.slice(2).toUpperCase()}`)).toEqual(
      expected,
    );
  });

  it.each([
    ["another function", `0xa9059cbb${DATA.slice(10)}`],
    ["a short public key", encode("0xabab", CREDENTIALS, SIGNATURE)],
    ["short credentials", encode(PUBKEY, "0x01", SIGNATURE)],
    ["a short signature", encode(PUBKEY, CREDENTIALS, "0xcd")],
    ["extra bytes", `${DATA}00`],
    ["a moved offset", DATA.replace(/80/, "a0")],
    ["dirty padding", DATA.replace(/(ab){48}00/, `${"ab".repeat(48)}01`)],
    ["no data", undefined],
  ])("returns null for %s", (_, data) => {
    expect(decodeDepositCalldata(data)).toBeNull();
  });
});
