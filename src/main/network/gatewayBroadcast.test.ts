import { Transaction, Wallet } from "ethers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { FakeGatewayState } from "./fakeGateway.fixtures";
import {
  callsOf,
  createGatewayPool,
  DEVNET_CHAIN_ID,
} from "./fakeGatewayPool.fixtures";
import { callGatewayRpc } from "./gatewayRpc";

const SEND = "eth_sendRawTransaction";

const SIGNER = new Wallet(`0x${"11".repeat(32)}`);
const ALREADY_KNOWN = { code: -32000, message: "already known" };
const NONCE_TOO_LOW = { code: -32000, message: "nonce too low" };
const NO_FUNDS = {
  code: -32000,
  message: "insufficient funds for gas * price + value",
};

let raw = "";
let hash = "";

beforeAll(async () => {
  raw = await SIGNER.signTransaction({
    chainId: DEVNET_CHAIN_ID,
    nonce: 0,
    gasLimit: 21_000n,
    gasPrice: 1n,
    to: `0x${"22".repeat(20)}`,
    value: 1n,
  });
  // A signed transaction always has a hash; "" would fail every assertion.
  hash = Transaction.from(raw).hash ?? "";
});

const broadcastWith = async (
  a: Partial<FakeGatewayState>,
  b: Partial<FakeGatewayState>,
) => {
  const pool = await createGatewayPool([a, b]);
  return { ...pool, reply: await callGatewayRpc(pool.selector, SEND, [raw]) };
};

describe("two-gateway broadcast", () => {
  it("sends the transaction to both gateways", async () => {
    const { reply, states } = await broadcastWith({}, {});

    expect(reply).toEqual({ result: hash });
    expect(states[0].rawTransactions).toEqual([raw]);
    expect(states[1].rawTransactions).toEqual([raw]);
  });

  it("succeeds when the second gateway already knows the transaction", async () => {
    const { reply } = await broadcastWith({}, { rawTxError: ALREADY_KNOWN });

    expect(reply).toEqual({ result: hash });
  });

  it("succeeds when only the second gateway accepts it", async () => {
    const { reply } = await broadcastWith({ rawTxError: ALREADY_KNOWN }, {});

    expect(reply).toEqual({ result: hash });
  });

  it("succeeds when the second gateway says nonce too low", async () => {
    const { reply } = await broadcastWith({}, { rawTxError: NONCE_TOO_LOW });

    expect(reply).toEqual({ result: hash });
  });

  it("succeeds when the second gateway refuses for real but the first accepts", async () => {
    const { reply } = await broadcastWith({}, { rawTxError: NO_FUNDS });

    expect(reply).toEqual({ result: hash });
  });

  it("succeeds when both already know it and a gateway finds it by hash", async () => {
    const { reply } = await broadcastWith(
      { rawTxError: ALREADY_KNOWN, knownTxHashes: [hash] },
      { rawTxError: ALREADY_KNOWN },
    );

    expect(reply).toEqual({ result: hash });
  });

  it("succeeds when both already know it and only the second finds it by hash", async () => {
    const { reply } = await broadcastWith(
      { rawTxError: ALREADY_KNOWN },
      { rawTxError: ALREADY_KNOWN, knownTxHashes: [hash] },
    );

    expect(reply).toEqual({ result: hash });
  });

  it("fails with the first gateway's error when nonce too low names another transaction", async () => {
    const { reply } = await broadcastWith(
      { rawTxError: NONCE_TOO_LOW },
      { rawTxError: NONCE_TOO_LOW },
    );

    expect(reply).toEqual({ error: NONCE_TOO_LOW });
  });

  it("returns the first gateway's error unchanged when both refuse for real", async () => {
    const { reply } = await broadcastWith(
      { rawTxError: NO_FUNDS },
      { rawTxError: { code: -32000, message: "gas too low" } },
    );

    expect(reply).toEqual({ error: NO_FUNDS });
  });

  it("succeeds on the first gateway and reports the second when it is down", async () => {
    const pool = await createGatewayPool([{}, {}]);
    pool.states[1].isDown = true;
    const report = vi.spyOn(pool.selector, "reportExecutionFailure");

    const reply = await callGatewayRpc(pool.selector, SEND, [raw]);

    expect(reply).toEqual({ result: hash });
    expect(report).toHaveBeenCalledWith("b");
  });

  it("answers no gateway when both are down", async () => {
    const pool = await createGatewayPool([{}, {}]);
    pool.states.forEach((state) => (state.isDown = true));

    const reply = await callGatewayRpc(pool.selector, SEND, [raw]);

    expect("error" in reply && reply.error.message).toMatch(
      /^No CointMU servers answer/,
    );
  });

  it("sends to one gateway when it is the only healthy one", async () => {
    const pool = await createGatewayPool([{}]);

    expect(await callGatewayRpc(pool.selector, SEND, [raw])).toEqual({
      result: hash,
    });
    expect(callsOf(pool.states[0], "eth_sendRawTransaction")).toBe(1);
  });
});

describe("broadcast timing and failover", () => {
  it("answers with the first hash without waiting for a hanging gateway", async () => {
    const pool = await createGatewayPool([{}, {}]);
    pool.states[1].isHanging = true;
    const started = performance.now();

    const reply = await callGatewayRpc(pool.selector, SEND, [raw]);

    expect(reply).toEqual({ result: hash });
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("fails over to a third gateway when both of the pair are down", async () => {
    const pool = await createGatewayPool([{}, {}, {}]);
    pool.states[0].isDown = true;
    pool.states[1].isDown = true;

    const reply = await callGatewayRpc(pool.selector, SEND, [raw]);

    expect(reply).toEqual({ result: hash });
    expect(pool.states[2].rawTransactions).toEqual([raw]);
  });
});

describe("callGatewayRpc broadcast", () => {
  it("broadcasts eth_sendRawTransaction to two gateways", async () => {
    const pool = await createGatewayPool([{}, {}]);

    await callGatewayRpc(pool.selector, "eth_sendRawTransaction", [raw]);

    expect(pool.states.map((s) => s.rawTransactions.length)).toEqual([1, 1]);
  });
});
