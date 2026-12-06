import { describe, expect, it } from "vitest";
import type { JsonRpcEnvelope } from "../../bridge/types";
import { checkChainId } from "./chainIdCheck";

const DEVNET_CHAIN_ID = 19129;
const MAINNET_CHAIN_ID = 1912;

const reply = (envelope: JsonRpcEnvelope) => () => Promise.resolve(envelope);

describe("checkChainId", () => {
  it("accepts chain 19129 when it expects 19129", async () => {
    expect(
      await checkChainId(reply({ result: "0x4ab9" }), DEVNET_CHAIN_ID),
    ).toEqual({ isOk: true });
  });

  it("accepts chain 1912 when it expects 1912", async () => {
    expect(
      await checkChainId(reply({ result: "0x778" }), MAINNET_CHAIN_ID),
    ).toEqual({ isOk: true });
  });

  it("refuses the devnet when it expects mainnet", async () => {
    const check = await checkChainId(
      reply({ result: "0x4ab9" }),
      MAINNET_CHAIN_ID,
    );

    expect(check).toEqual({
      isOk: false,
      reason: "the node is on chain 19129, expected 1912",
    });
  });

  it.each([
    ["CointMU mainnet 1912", "0x778"],
    ["Ethereum mainnet", "0x1"],
    ["a neighbour of 19129", "0x4aba"],
  ])("refuses %s when it expects 19129", async (_name, chainIdHex) => {
    const check = await checkChainId(
      reply({ result: chainIdHex }),
      DEVNET_CHAIN_ID,
    );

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
    expect((await checkChainId(reply({ result }), DEVNET_CHAIN_ID)).isOk).toBe(
      false,
    );
  });

  it("refuses when the node is unreachable", async () => {
    const check = await checkChainId(
      reply({ error: { code: -32603, message: "geth HTTP unreachable" } }),
      DEVNET_CHAIN_ID,
    );

    expect(check).toEqual({
      isOk: false,
      reason: "eth_chainId failed: geth HTTP unreachable",
    });
  });
});
