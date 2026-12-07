import { describe, expect, it, vi } from "vitest";

vi.mock("i18next", () => ({
  default: {
    t: (key: string, options?: object) =>
      `${key}${JSON.stringify(options ?? {})}`,
  },
}));
vi.mock("@/entities/wallet", () => ({}));
vi.mock("@/shared/api", () => ({}));

const { parseTransferError } = await import("./transfer.service");
const { ChainMismatchError } = await import("../model/signing-chain");

describe("parseTransferError", () => {
  it("explains a chain mismatch the wallet refused to sign (#188)", () => {
    expect(parseTransferError(new ChainMismatchError(1912, 1))).toBe(
      'common:errors.CHAIN_MISMATCH{"reported":1}',
    );
  });

  it("explains a raw transaction main refused to broadcast", () => {
    expect(parseTransferError(new Error("CHAIN_MISMATCH"))).toBe(
      'common:errors.CHAIN_MISMATCH{"reported":"?"}',
    );
  });
});
