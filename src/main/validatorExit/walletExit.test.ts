import { rm } from "node:fs/promises";
import { Transaction, Wallet } from "ethers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JsonRpcEnvelope } from "../../bridge/types";
import { DEVNET } from "../network/networkProfiles";
import type { KeyVault } from "../validatorKeys/keyVault";
import { temporaryVault } from "../validatorKeys/keyVault.fixtures";
import { WITHDRAWAL_REQUEST_CONTRACT } from "./exitRequest";
import type { ExitSubject } from "./exitSubject";
import { createWalletExitSession, type WalletExitDeps } from "./walletExit";

const CHAIN_ID = 19129;
const WALLET = new Wallet(`0x${"11".repeat(32)}`);
const OTHER_WALLET = new Wallet(`0x${"22".repeat(32)}`);
const PUBKEY = `0x${"ab".repeat(48)}`;
const REFUSED: JsonRpcEnvelope = { error: { code: -32000, message: "no" } };
const code = (value: string) => expect.objectContaining({ code: value });

describe("wallet exit session", () => {
  let vault: KeyVault;
  let wallet: string | null;
  let subject: ExitSubject;
  let replies: Record<string, JsonRpcEnvelope>;
  let calls: string[];
  let confirm: ReturnType<typeof vi.fn<WalletExitDeps["confirm"]>>;
  let session: ReturnType<typeof createWalletExitSession>;

  beforeEach(async () => {
    vault = await temporaryVault();
    wallet = WALLET.address;
    subject = {
      index: "77",
      pubkey: PUBKEY,
      withdrawalAddress: WALLET.address.toLowerCase(),
    };
    replies = {
      eth_call: { result: `0x${"0".repeat(63)}1` },
      eth_sendRawTransaction: { result: "0xhash" },
      eth_getTransactionByHash: { result: null },
    };
    calls = [];
    confirm = vi.fn(async () => true);
    session = createWalletExitSession({
      vault,
      chainId: CHAIN_ID,
      chainParams: () => DEVNET.chainParams,
      walletAddress: () => wallet,
      readSubject: async () => subject,
      rpc: async (method) => {
        calls.push(method);
        return replies[method] ?? REFUSED;
      },
      confirm,
    });
  });
  afterEach(() => rm(vault.nodeRoot, { recursive: true, force: true }));

  const signedWith = async (
    change: Record<string, unknown> = {},
    signer = WALLET,
  ): Promise<string> => {
    const { transaction } = await session.prepare("77");
    calls = [];
    return signer.signTransaction({
      to: transaction.to,
      value: BigInt(transaction.value),
      data: transaction.data,
      chainId: CHAIN_ID,
      nonce: 0,
      gasLimit: 200_000n,
      gasPrice: 1n,
      ...change,
    });
  };

  it("prepares a full exit for the withdrawal address", async () => {
    expect(await session.prepare("77")).toEqual({
      index: "77",
      pubkey: PUBKEY,
      withdrawalAddress: WALLET.address,
      transaction: {
        to: WITHDRAWAL_REQUEST_CONTRACT,
        value: "1",
        data: `${PUBKEY}0000000000000000`,
      },
    });
  });

  it("refuses any other wallet, 0x00 credentials and no wallet", async () => {
    wallet = OTHER_WALLET.address;
    await expect(session.prepare("77")).rejects.toThrow(
      code("EXIT_WRONG_WALLET"),
    );
    wallet = WALLET.address;
    subject = { ...subject, withdrawalAddress: null };
    await expect(session.prepare("77")).rejects.toThrow(
      code("EXIT_WRONG_WALLET"),
    );
    wallet = null;
    await expect(session.prepare("77")).rejects.toThrow(code("NO_WALLET"));
  });

  it("confirms with the fee, then sends", async () => {
    const raw = await signedWith();

    const hash = await session.submit(raw);

    expect(hash).toBe(Transaction.from(raw).hash);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ index: "77", pubkey: PUBKEY }),
      "1",
    );
    expect(calls).toEqual(["eth_sendRawTransaction"]);
  });

  it.each([
    ["another contract", { to: OTHER_WALLET.address }],
    ["another value", { value: 2n }],
    ["another key", { data: `0x${"cd".repeat(48)}0000000000000000` }],
    ["another chain", { chainId: 1 }],
  ])("refuses a transaction with %s", async (_case, change) => {
    const raw = await signedWith(change);

    await expect(session.submit(raw)).rejects.toThrow(code("EXIT_TX_MISMATCH"));
    expect(confirm).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("refuses another sender", async () => {
    const raw = await signedWith({}, OTHER_WALLET);

    await expect(session.submit(raw)).rejects.toThrow(code("EXIT_TX_MISMATCH"));
  });

  it("sends nothing when the user declines", async () => {
    const raw = await signedWith();
    confirm.mockResolvedValueOnce(false);

    await expect(session.submit(raw)).rejects.toThrow(code("EXIT_DECLINED"));
    expect(calls).toEqual([]);
  });

  it("needs a prepared exit, and uses it once", async () => {
    const raw = await signedWith();
    session.cancel();
    await expect(session.submit(raw)).rejects.toThrow(code("EXIT_EXPIRED"));

    await session.submit(await signedWith());
    await expect(session.submit(raw)).rejects.toThrow(code("EXIT_EXPIRED"));
  });

  it.each([
    ["no server has it", { result: null }, "EXIT_REFUSED"],
    ["no server can say", REFUSED, "EXIT_UNKNOWN"],
  ])("tells when %s", async (_case, found, refusal) => {
    const raw = await signedWith();
    replies.eth_sendRawTransaction = REFUSED;
    replies.eth_getTransactionByHash = found;

    await expect(session.submit(raw)).rejects.toThrow(code(refusal));
  });
});
