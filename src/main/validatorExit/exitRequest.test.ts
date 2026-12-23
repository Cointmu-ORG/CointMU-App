import { describe, expect, it, vi } from "vitest";
import type { JsonRpcEnvelope } from "../../bridge/types";
import {
  exitRequestTransaction,
  MAX_EXIT_FEE_WEI,
  WITHDRAWAL_REQUEST_CONTRACT,
} from "./exitRequest";

const PUBKEY = `0x${"ab".repeat(48)}`;
const word = (value: bigint): string =>
  `0x${value.toString(16).padStart(64, "0")}`;
const rpcOf = (answer: JsonRpcEnvelope) => vi.fn(async () => answer);
const unavailable = expect.objectContaining({ code: "EXIT_UNAVAILABLE" });

describe("exitRequestTransaction", () => {
  it("asks for a full exit: the key, amount 0, and the fee as value", async () => {
    const rpc = rpcOf({ result: word(3n) });

    const transaction = await exitRequestTransaction(rpc, PUBKEY);

    expect(rpc).toHaveBeenCalledWith("eth_call", [
      { to: WITHDRAWAL_REQUEST_CONTRACT },
      "latest",
    ]);
    expect(transaction).toEqual({
      to: "0x00000961Ef480Eb55e80D19ad83579A64c007002",
      value: "3",
      data: `${PUBKEY}${"00".repeat(8)}`,
    });
  });

  it("takes a fee at the cap", async () => {
    const rpc = rpcOf({ result: word(MAX_EXIT_FEE_WEI) });

    await expect(exitRequestTransaction(rpc, PUBKEY)).resolves.toMatchObject({
      value: MAX_EXIT_FEE_WEI.toString(),
    });
  });

  it.each<[string, JsonRpcEnvelope]>([
    ["no contract on the chain", { result: "0x" }],
    ["an answer that is no number", { result: null }],
    ["an error", { error: { code: -32000, message: "reverted" } }],
    ["a fee above the cap", { result: word(MAX_EXIT_FEE_WEI + 1n) }],
  ])("refuses %s", async (_case, answer) => {
    await expect(exitRequestTransaction(rpcOf(answer), PUBKEY)).rejects.toThrow(
      unavailable,
    );
  });
});
