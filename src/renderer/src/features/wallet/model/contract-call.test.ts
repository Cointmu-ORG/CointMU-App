import { Transaction, Wallet } from "ethers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { quoteContractCall, signContractCall } from "./contract-call";

const api = vi.hoisted(() => ({
  call: vi.fn(),
  estimateGas: vi.fn(),
  getBalance: vi.fn(),
}));
vi.mock("@/shared/api", () => ({
  call: api.call,
  createNodeProvider: () => ({
    estimateGas: api.estimateGas,
    getBalance: api.getBalance,
  }),
}));
vi.mock("./gas-estimation.hook", () => ({
  applyGasBuffer: (estimate: bigint) => (estimate * 120n) / 100n,
  formatGasFee: (gasLimit: bigint) => `fee of ${gasLimit}`,
}));

const CHAIN_ID = 19129;
const GAS_PRICE = 10n;
const REQUEST = { to: `0x${"22".repeat(20)}`, value: 1_000n, data: "0xab" };
const SENDER = `0x${"11".repeat(20)}`;
// 1000 gas with the 20% buffer, at the gas price.
const FEE_WEI = 1_200n * GAS_PRICE;

beforeEach(() => {
  vi.stubGlobal("window", { systemInfo: { chainId: CHAIN_ID } });
  api.estimateGas.mockResolvedValue(1_000n);
  api.call.mockImplementation(async (method: string) =>
    method === "eth_getTransactionCount"
      ? "0x7"
      : method === "eth_gasPrice"
        ? `0x${GAS_PRICE.toString(16)}`
        : `0x${CHAIN_ID.toString(16)}`,
  );
});

describe("quoteContractCall", () => {
  it.each([
    [REQUEST.value + FEE_WEI, true],
    [REQUEST.value + FEE_WEI - 1n, false],
  ])("with a balance of %s is affordable: %s", async (balance, expected) => {
    api.getBalance.mockResolvedValue(balance);

    expect(await quoteContractCall(SENDER, REQUEST)).toEqual({
      gasLimit: 1_200n,
      gasPriceHex: "0xa",
      feeCmu: "fee of 1200",
      isAffordable: expected,
    });
    expect(api.estimateGas).toHaveBeenCalledWith({ from: SENDER, ...REQUEST });
  });

  it.each([
    [REQUEST.value + 200_000n * GAS_PRICE, true],
    [REQUEST.value + 200_000n * GAS_PRICE - 1n, false],
  ])(
    "uses the call's own gas limit for the fee; balance %s is affordable: %s",
    async (balance, expected) => {
      const fixed = { ...REQUEST, gasLimit: 200_000n };
      api.getBalance.mockResolvedValue(balance);

      expect(await quoteContractCall(SENDER, fixed)).toEqual({
        gasLimit: 200_000n,
        gasPriceHex: "0xa",
        feeCmu: "fee of 200000",
        isAffordable: expected,
      });
      // Still run, so a call that would revert is refused.
      expect(api.estimateGas).toHaveBeenCalledWith({ from: SENDER, ...fixed });
    },
  );

  it("refuses when the server names no gas price", async () => {
    api.getBalance.mockResolvedValue(0n);
    api.call.mockResolvedValue(null);

    await expect(quoteContractCall(SENDER, REQUEST)).rejects.toThrow();
  });
});

describe("signContractCall", () => {
  const quote = {
    gasLimit: 1_200n,
    gasPriceHex: "0xa",
    feeCmu: "",
    isAffordable: true,
  };

  it("signs exactly the call, for this chain, and sends nothing", async () => {
    const wallet = new Wallet(`0x${"01".repeat(32)}`);
    const tx = Transaction.from(await signContractCall(wallet, REQUEST, quote));

    expect(tx).toMatchObject({
      from: wallet.address,
      to: REQUEST.to,
      value: REQUEST.value,
      data: REQUEST.data,
      nonce: 7,
      chainId: BigInt(CHAIN_ID),
      gasLimit: quote.gasLimit,
      gasPrice: GAS_PRICE,
    });
    expect(api.call).not.toHaveBeenCalledWith(
      "eth_sendRawTransaction",
      expect.anything(),
    );
  });

  it("refuses when the server is on another chain", async () => {
    api.call.mockResolvedValue("0x1");
    const wallet = new Wallet(`0x${"01".repeat(32)}`);

    await expect(signContractCall(wallet, REQUEST, quote)).rejects.toThrow();
  });
});
