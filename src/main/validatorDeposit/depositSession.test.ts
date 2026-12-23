import { rm } from "node:fs/promises";
import type { IKeystore } from "@chainsafe/bls-keystore";
import { AbiCoder, Transaction, Wallet } from "ethers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JsonRpcEnvelope } from "../../bridge/types";
import { WithdrawalKind } from "../../bridge/validator-deposit";
import { ValidatorKeyState } from "../../bridge/validator-keys";
import type { ChainParams } from "../network/networkProfiles";
import fixture from "../validatorKeys/fixtures/deposit-cli-v1.3.0.json";
import { writeActiveKeystore } from "../validatorKeys/keyFiles";
import { setKeyStates, writeKeyRecord } from "../validatorKeys/keyRecord";
import type { KeyVault } from "../validatorKeys/keyVault";
import {
  SCRYPT_TEST_TIMEOUT_MS,
  TEST_NOW_MS,
  temporaryVault,
} from "../validatorKeys/keyVault.fixtures";
import { savePassword } from "../validatorKeys/passwordStore";
import { ValidatorKeyError } from "../validatorKeys/validatorKeyError";
import { DEPOSIT_RECORD_KEY } from "./depositRecord";
import { createDepositSession, type DepositDeps } from "./depositSession";

const CHAIN_ID = 19129;
const CONTRACT = "0x00000000219ab540356cBB839Cbe05303d7705Fa";
const PUBKEY = `0x${fixture.keystore.pubkey}`;
const WALLET = new Wallet(`0x${"11".repeat(32)}`);
const OTHER_WALLET = new Wallet(`0x${"22".repeat(32)}`);
const DEPOSIT_WEI = 32n * 10n ** 18n;
const PARAMS: ChainParams = {
  genesisValidatorsRoot: `0x${"4c".repeat(32)}`,
  genesisForkVersion: "0xc0de0000",
  capellaForkVersion: "0x40000000",
  beaconGenesisTime: TEST_NOW_MS / 1000 - 3600,
  slotDurationMs: 6000,
  depositContract: { address: CONTRACT, block: 0 },
};
const REFUSED: JsonRpcEnvelope = { error: { code: -32000, message: "no" } };

const code = (value: string) => expect.objectContaining({ code: value });

async function storeFixtureKey(
  vault: KeyVault,
  state: ValidatorKeyState,
): Promise<void> {
  const stored = await savePassword(vault.passwords, "throwaway-test-pw");
  await writeActiveKeystore(vault.nodeRoot, fixture.keystore as IKeystore);
  writeKeyRecord(vault.store, {
    pubkey: PUBKEY,
    origin: "created",
    createdAtMs: TEST_NOW_MS,
    slashingProtection: "new-key",
    signingNotBeforeEpoch: null,
    ...stored,
  });
  setKeyStates(vault.store, [PUBKEY], state);
}

describe("deposit session", { timeout: SCRYPT_TEST_TIMEOUT_MS }, () => {
  let vault: KeyVault;
  let replies: Record<string, JsonRpcEnvelope>;
  let events: string[];
  let wallet: string | null;
  let params: ChainParams | null;
  let checkOnChain: ReturnType<typeof vi.fn<DepositDeps["checkOnChain"]>>;
  let confirm: ReturnType<typeof vi.fn<DepositDeps["confirm"]>>;
  let session: ReturnType<typeof createDepositSession>;

  beforeEach(async () => {
    vault = await temporaryVault();
    await storeFixtureKey(vault, ValidatorKeyState.ACTIVE_HERE);
    replies = {
      eth_getTransactionReceipt: { result: null },
      eth_getTransactionByHash: { result: null },
      eth_sendRawTransaction: { result: "0xhash" },
    };
    events = [];
    wallet = WALLET.address;
    params = PARAMS;
    checkOnChain = vi.fn(async () => void events.push("check"));
    confirm = vi.fn(async () => {
      events.push("confirm");
      return true;
    });
    session = createDepositSession({
      vault,
      chainId: CHAIN_ID,
      chainParams: () => params,
      walletAddress: () => wallet,
      checkOnChain,
      rpc: async (method) => {
        const isRecorded = Boolean(vault.store.get(DEPOSIT_RECORD_KEY));
        events.push(isRecorded ? `${method} (recorded)` : method);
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
    const { transaction } = await session.prepare(WithdrawalKind.SWEEP);
    events = [];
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

  describe("prepare", () => {
    it.each([
      [WithdrawalKind.SWEEP, "01"],
      [WithdrawalKind.COMPOUNDING, "02"],
    ])("builds the %s deposit to the wallet", async (kind, byte) => {
      const deposit = await session.prepare(kind);
      const [pubkey, credentials] = AbiCoder.defaultAbiCoder().decode(
        ["bytes", "bytes", "bytes", "bytes32"],
        `0x${deposit.transaction.data.slice(10)}`,
      );

      expect(deposit).toMatchObject({
        pubkey: PUBKEY,
        kind,
        withdrawalAddress: WALLET.address,
        transaction: { to: CONTRACT, value: DEPOSIT_WEI.toString() },
      });
      expect(deposit.transaction.data.slice(0, 10)).toBe("0x22895118");
      expect(pubkey).toBe(PUBKEY);
      expect(credentials).toBe(
        `0x${byte}${"00".repeat(11)}${WALLET.address.slice(2).toLowerCase()}`,
      );
      expect(checkOnChain).toHaveBeenCalledWith({
        pubkey: PUBKEY,
        chainId: CHAIN_ID,
        contract: CONTRACT,
      });
    });

    it("refuses without chain parameters, a wallet or a key", async () => {
      params = null;
      await expect(session.prepare(WithdrawalKind.SWEEP)).rejects.toThrow(
        code("UNSUPPORTED_NETWORK"),
      );
      params = PARAMS;
      wallet = null;
      await expect(session.prepare(WithdrawalKind.SWEEP)).rejects.toThrow(
        code("NO_WALLET"),
      );
      wallet = WALLET.address;
      vault.store.set("validator.key", null);
      await expect(session.prepare(WithdrawalKind.SWEEP)).rejects.toThrow(
        code("NO_KEY"),
      );
    });

    it.each([ValidatorKeyState.HELD, ValidatorKeyState.BLOCKED])(
      "refuses a key that is %s",
      async (state) => {
        setKeyStates(vault.store, [PUBKEY], state);

        await expect(session.prepare(WithdrawalKind.SWEEP)).rejects.toThrow(
          code("KEY_NOT_ACTIVE"),
        );
      },
    );

    it("passes on why the chain check refused", async () => {
      checkOnChain.mockRejectedValueOnce(
        new ValidatorKeyError("ALREADY_ON_CHAIN", "known"),
      );

      await expect(session.prepare(WithdrawalKind.SWEEP)).rejects.toThrow(
        code("ALREADY_ON_CHAIN"),
      );
    });
  });

  describe("submit", () => {
    it("confirms, checks the chain, records, then broadcasts", async () => {
      const raw = await signedWith();

      const hash = await session.submit(raw);

      expect(hash).toBe(Transaction.from(raw).hash);
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ pubkey: PUBKEY }),
      );
      expect(events).toEqual([
        "confirm",
        "check",
        "eth_sendRawTransaction (recorded)",
      ]);
      expect(vault.store.get(DEPOSIT_RECORD_KEY)).toEqual({
        pubkey: PUBKEY,
        txHash: hash,
        from: WALLET.address,
        sentAtMs: TEST_NOW_MS,
      });
    });

    it.each([
      ["another contract", { to: OTHER_WALLET.address }],
      ["another value", { value: 1n }],
      ["other call data", { data: "0x22895118" }],
      ["another chain", { chainId: 1 }],
    ])("refuses a transaction with %s", async (_case, change) => {
      const raw = await signedWith(change);

      await expect(session.submit(raw)).rejects.toThrow(
        code("DEPOSIT_TX_MISMATCH"),
      );
      expect(events).toEqual([]);
    });

    it("refuses another sender, and bytes that are no transaction", async () => {
      const raw = await signedWith({}, OTHER_WALLET);

      await expect(session.submit(raw)).rejects.toThrow(
        code("DEPOSIT_TX_MISMATCH"),
      );
      await expect(session.submit("0x00")).rejects.toThrow(
        code("DEPOSIT_TX_MISMATCH"),
      );
      expect(events).toEqual([]);
    });

    it("sends nothing when the user declines", async () => {
      const raw = await signedWith();
      confirm.mockResolvedValueOnce(false);

      await expect(session.submit(raw)).rejects.toThrow(
        code("DEPOSIT_DECLINED"),
      );
      expect(events).toEqual([]);
      expect(vault.store.get(DEPOSIT_RECORD_KEY)).toBeUndefined();
    });

    it("sends nothing when the chain changed after prepare", async () => {
      const raw = await signedWith();
      checkOnChain.mockRejectedValueOnce(
        new ValidatorKeyError("ALREADY_ON_CHAIN", "known"),
      );

      await expect(session.submit(raw)).rejects.toThrow(
        code("ALREADY_ON_CHAIN"),
      );
      expect(events).toEqual(["confirm"]);
    });

    it("sends nothing when the key was blocked after prepare", async () => {
      const raw = await signedWith();
      setKeyStates(vault.store, [PUBKEY], ValidatorKeyState.BLOCKED);

      await expect(session.submit(raw)).rejects.toThrow(code("KEY_NOT_ACTIVE"));
      expect(events).toEqual(["confirm"]);
    });

    it("needs a prepared deposit, and uses it once", async () => {
      const raw = await signedWith();
      session.cancel();
      await expect(session.submit(raw)).rejects.toThrow(
        code("DEPOSIT_EXPIRED"),
      );

      await session.submit(await signedWith());
      await expect(session.submit(raw)).rejects.toThrow(
        code("DEPOSIT_EXPIRED"),
      );
    });

    it("forgets a deposit the network refused", async () => {
      const raw = await signedWith();
      replies.eth_sendRawTransaction = REFUSED;

      await expect(session.submit(raw)).rejects.toThrow(
        code("BROADCAST_FAILED"),
      );
      expect(await session.state()).toBe("not-sent");
    });

    it("counts a deposit as sent when a server has it despite the error", async () => {
      const raw = await signedWith();
      replies.eth_sendRawTransaction = REFUSED;
      replies.eth_getTransactionByHash = { result: {} };

      await expect(session.submit(raw)).resolves.toBe(
        Transaction.from(raw).hash,
      );
      expect(await session.state()).toBe("pending");
    });

    it("keeps the record when no server can say", async () => {
      const raw = await signedWith();
      replies.eth_sendRawTransaction = REFUSED;
      replies.eth_getTransactionByHash = REFUSED;

      await expect(session.submit(raw)).rejects.toThrow(
        code("BROADCAST_UNKNOWN"),
      );
      expect(await session.state()).toBe("pending");
    });
  });

  describe("state", () => {
    it("is not-sent before the first deposit", async () => {
      expect(await session.state()).toBe("not-sent");
    });

    it.each<[string, JsonRpcEnvelope, JsonRpcEnvelope, string]>([
      ["mined", { result: { status: "0x1" } }, { result: {} }, "included"],
      ["reverted", { result: { status: "0x0" } }, { result: {} }, "not-sent"],
      ["waiting", { result: null }, { result: {} }, "pending"],
      ["lost", { result: null }, { result: null }, "not-sent"],
      ["not readable", REFUSED, REFUSED, "pending"],
    ])("of a %s transaction", async (_case, receipt, found, state) => {
      await session.submit(await signedWith());
      replies.eth_getTransactionReceipt = receipt;
      replies.eth_getTransactionByHash = found;

      expect(await session.state()).toBe(state);
      const again = session.prepare(WithdrawalKind.SWEEP);
      await (state === "not-sent"
        ? expect(again).resolves.toBeDefined()
        : expect(again).rejects.toThrow(code("DEPOSIT_SENT")));
    });

    it("keeps a lost deposit of another account as sent", async () => {
      await session.submit(await signedWith());
      // Another sender's nonce cannot replace the lost transaction.
      wallet = OTHER_WALLET.address;

      expect(await session.state()).toBe("pending");
      await expect(session.prepare(WithdrawalKind.SWEEP)).rejects.toThrow(
        code("DEPOSIT_SENT"),
      );
      wallet = null;
      expect(await session.state()).toBe("pending");
      wallet = WALLET.address;
      expect(await session.state()).toBe("not-sent");
    });

    it("refuses a damaged record instead of allowing a second deposit", async () => {
      vault.store.set(DEPOSIT_RECORD_KEY, { pubkey: PUBKEY });

      await expect(session.state()).rejects.toThrow("malformed");
    });
  });
});
