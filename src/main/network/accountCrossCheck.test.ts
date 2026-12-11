import { describe, expect, it, vi } from "vitest";
import { AccountCheckOutcome, CrossCheckKind } from "../../bridge/types";
import { crossCheckAccount } from "./accountCrossCheck";
import type { FakeGatewayState } from "./fakeGateway.fixtures";
import { createGatewayPool } from "./fakeGatewayPool.fixtures";
import { RPC_READ_TIMEOUT_MS } from "./gatewayRpc";

const ADDRESS = `0x${"33".repeat(20)}`;
const ONE_ETHER = "0xde0b6b3a7640000";
const TWO_ETHER = "0x1bc16d674ec80000";

const account = (
  nonce: number,
  balance: string,
): Partial<FakeGatewayState> => ({
  nonces: { [ADDRESS]: nonce },
  balances: { [ADDRESS]: balance },
});

async function check(
  a: Partial<FakeGatewayState>,
  b?: Partial<FakeGatewayState>,
) {
  const pool = await createGatewayPool(b === undefined ? [a] : [a, b]);
  const report = vi.spyOn(pool.selector, "reportMismatch");
  const result = await crossCheckAccount(pool.selector, ADDRESS);
  return { result, report, states: pool.states };
}

describe("crossCheckAccount", () => {
  it("agrees when both gateways give the same nonce and balance", async () => {
    const { result, report } = await check(
      account(3, ONE_ETHER),
      account(3, ONE_ETHER),
    );

    expect(result).toEqual({ outcome: AccountCheckOutcome.AGREE });
    expect(report).not.toHaveBeenCalled();
  });

  it("reports a nonce mismatch with both values", async () => {
    const { result, report } = await check(
      account(3, ONE_ETHER),
      account(4, ONE_ETHER),
    );

    expect(result).toEqual({
      outcome: AccountCheckOutcome.MISMATCH,
      mismatch: expect.objectContaining({
        kind: CrossCheckKind.NONCE,
        selectedId: "a",
        otherId: "b",
        selectedValue: "3",
        otherValue: "4",
      }),
    });
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("reports a balance mismatch in wei", async () => {
    const { result } = await check(
      account(3, ONE_ETHER),
      account(3, TWO_ETHER),
    );

    expect(result).toMatchObject({
      outcome: AccountCheckOutcome.MISMATCH,
      mismatch: {
        kind: CrossCheckKind.BALANCE,
        selectedValue: "1000000000000000000",
        otherValue: "2000000000000000000",
      },
    });
  });

  it("reads both gateways at the lower head", async () => {
    const { states } = await check(
      { ...account(3, ONE_ETHER), head: 1000 },
      { ...account(3, ONE_ETHER), head: 1003 },
    );

    for (const state of states) {
      expect(state.rpcParams).toContainEqual([ADDRESS, "0x3e8"]);
    }
  });

  it("is unchecked, not a mismatch, when the gateways hold different blocks at that height", async () => {
    const { result, report } = await check(
      {
        ...account(3, ONE_ETHER),
        blockHashes: { 1000: `0x${"a1".repeat(32)}` },
      },
      {
        ...account(4, ONE_ETHER),
        blockHashes: { 1000: `0x${"b2".repeat(32)}` },
      },
    );

    expect(result).toEqual({ outcome: AccountCheckOutcome.UNCHECKED });
    expect(report).not.toHaveBeenCalled();
  });

  it("gives each read the normal read timeout, not the 3 s probe one", async () => {
    const pool = await createGatewayPool([
      account(3, ONE_ETHER),
      account(3, ONE_ETHER),
    ]);
    const timeout = vi.spyOn(AbortSignal, "timeout");

    await crossCheckAccount(pool.selector, ADDRESS);

    const timeoutsMs = new Set(timeout.mock.calls.map(([ms]) => ms));
    timeout.mockRestore();
    expect([...timeoutsMs]).toEqual([RPC_READ_TIMEOUT_MS]);
  });

  it("is unchecked with only one healthy gateway", async () => {
    const { result } = await check(account(3, ONE_ETHER));

    expect(result).toEqual({ outcome: AccountCheckOutcome.UNCHECKED });
  });

  it("is unchecked, not a mismatch, when the second gateway stops answering", async () => {
    const { result, report } = await check(account(3, ONE_ETHER), {
      ...account(9, TWO_ETHER),
      unreachableMethods: ["eth_getBalance"],
    });

    expect(result).toEqual({ outcome: AccountCheckOutcome.UNCHECKED });
    expect(report).not.toHaveBeenCalled();
  });
});
