import { describe, expect, it } from "vitest";
import { ChainMismatchError, resolveSigningChainId } from "./signing-chain";

const MAINNET_CHAIN_ID = 1912;

describe("resolveSigningChainId", () => {
  it("signs with the profile chain id when the server agrees", () => {
    expect(resolveSigningChainId(MAINNET_CHAIN_ID, "0x778")).toBe(1912);
  });

  it("refuses when the server reports another chain", () => {
    const attempt = (): number =>
      resolveSigningChainId(MAINNET_CHAIN_ID, "0x1");

    expect(attempt).toThrow(ChainMismatchError);
    try {
      attempt();
    } catch (err) {
      expect(err).toMatchObject({ expected: 1912, reported: 1 });
    }
  });

  it.each([null, undefined, "zz", "", 1912])(
    "refuses a reported chain id it cannot read: %j",
    (reported) => {
      expect(() => resolveSigningChainId(MAINNET_CHAIN_ID, reported)).toThrow(
        expect.objectContaining({ expected: 1912, reported: null }),
      );
    },
  );

  it("refuses without a profile chain id", () => {
    expect(() => resolveSigningChainId(undefined, "0x778")).toThrow(
      ChainMismatchError,
    );
  });
});
