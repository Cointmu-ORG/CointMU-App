import { Wallet } from "ethers";
import { describe, expect, it } from "vitest";
import { IpcErrorCode } from "../../bridge/types";
import { rawTxChainId, refuseForeignRawTx } from "./rawTxChain";

const PROFILE_CHAIN_ID = 1912;
const FOREIGN_CHAIN_ID = 1;
const SEND = "eth_sendRawTransaction";
const SEND_SYNC = "eth_sendRawTransactionSync";
const wallet = Wallet.createRandom();

function signType2(chainId: number): Promise<string> {
  return wallet.signTransaction({
    type: 2,
    chainId,
    nonce: 0,
    to: wallet.address,
    value: 1n,
    gasLimit: 21_000n,
    maxFeePerGas: 1n,
    maxPriorityFeePerGas: 1n,
  });
}

/** A pre-EIP-155 legacy tx: its signature commits to no chain. */
function signUnprotectedLegacy(): Promise<string> {
  return wallet.signTransaction({
    type: 0,
    chainId: 0,
    nonce: 0,
    to: wallet.address,
    value: 1n,
    gasLimit: 21_000n,
    gasPrice: 1n,
  });
}

const refused = {
  error: { code: -32602, message: IpcErrorCode.CHAIN_MISMATCH },
};

describe("rawTxChainId", () => {
  it("reads the chain id a transaction was signed for", async () => {
    expect(rawTxChainId(await signType2(PROFILE_CHAIN_ID))).toBe(1912n);
  });

  it.each([42, "0xzz", "", null])("is null for %j", (raw) => {
    expect(rawTxChainId(raw)).toBeNull();
  });

  it("is null for a legacy tx without a chain id", async () => {
    expect(rawTxChainId(await signUnprotectedLegacy())).toBeNull();
  });
});

describe("refuseForeignRawTx", () => {
  it("refuses a tx signed for another chain (#188)", async () => {
    const raw = await signType2(FOREIGN_CHAIN_ID);

    expect(refuseForeignRawTx(SEND, [raw], PROFILE_CHAIN_ID)).toEqual(refused);
  });

  it("forwards a tx for the profile's chain", async () => {
    const raw = await signType2(PROFILE_CHAIN_ID);

    expect(refuseForeignRawTx(SEND, [raw], PROFILE_CHAIN_ID)).toBeNull();
  });

  it("checks eth_sendRawTransactionSync too (#216)", async () => {
    const foreign = await signType2(FOREIGN_CHAIN_ID);
    const own = await signType2(PROFILE_CHAIN_ID);

    expect(refuseForeignRawTx(SEND_SYNC, [foreign], PROFILE_CHAIN_ID)).toEqual(
      refused,
    );
    expect(refuseForeignRawTx(SEND_SYNC, [own], PROFILE_CHAIN_ID)).toBeNull();
  });

  it("refuses a tx whose chain it cannot read", async () => {
    const legacy = await signUnprotectedLegacy();

    expect(refuseForeignRawTx(SEND, [legacy], PROFILE_CHAIN_ID)).toEqual(
      refused,
    );
    expect(refuseForeignRawTx(SEND, ["0xzz"], PROFILE_CHAIN_ID)).toEqual(
      refused,
    );
    expect(refuseForeignRawTx(SEND, [], PROFILE_CHAIN_ID)).toEqual(refused);
  });

  it("leaves every other method alone", () => {
    expect(refuseForeignRawTx("eth_call", [], PROFILE_CHAIN_ID)).toBeNull();
  });
});
