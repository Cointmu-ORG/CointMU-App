import { describe, expect, it } from "vitest";
import type { JsonRpcEnvelope } from "../../bridge/types";
import { checkDevnetChain } from "./devnetChainCheck";

const reply = (envelope: JsonRpcEnvelope) => () => Promise.resolve(envelope);

describe("checkDevnetChain", () => {
  it("accepts chain 19129", async () => {
    expect(await checkDevnetChain(reply({ result: "0x4ab9" }))).toEqual({
      isOk: true,
    });
  });

  it.each([
    ["CointMU mainnet 1912", "0x778"],
    ["Ethereum mainnet", "0x1"],
    ["a neighbour of 19129", "0x4aba"],
  ])("refuses %s", async (_name, chainIdHex) => {
    const check = await checkDevnetChain(reply({ result: chainIdHex }));

    expect(check.isOk).toBe(false);
    expect(check).toMatchObject({
      reason: expect.stringContaining("expected 19129"),
    });
  });

  it.each([
    null,
    19129,
    "19129",
    "4ab9",
    "0x4ab9zz",
    "0x",
    "0xzz",
    { chainId: 19129 },
  ])("refuses the malformed result %j", async (result) => {
    expect((await checkDevnetChain(reply({ result }))).isOk).toBe(false);
  });

  it("refuses when the node is unreachable", async () => {
    const check = await checkDevnetChain(
      reply({ error: { code: -32603, message: "geth HTTP unreachable" } }),
    );

    expect(check).toEqual({
      isOk: false,
      reason: "eth_chainId failed: geth HTTP unreachable",
    });
  });
});
