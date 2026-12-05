import { beforeEach, describe, expect, it, vi } from "vitest";
import { PoolError, PoolErrorName } from "@/entities/staking-pool";
import { confirmAndWrite } from "./simulated-write";

const verifyPassword = vi.fn();
const getSetting = vi.fn();

vi.mock("@/entities/wallet", () => ({
  verifyPassword: (...args: unknown[]) => verifyPassword(...args),
}));
vi.mock("@/shared/api", () => ({
  getSetting: (...args: unknown[]) => getSetting(...args),
}));

describe("confirmAndWrite", () => {
  beforeEach(() => {
    verifyPassword.mockReset();
    getSetting.mockReset().mockResolvedValue("encrypted");
  });

  it("runs the write only after the password checks out", async () => {
    verifyPassword.mockResolvedValue(true);
    const write = vi.fn().mockResolvedValue({ shares: 1n });

    const outcome = await confirmAndWrite("right", write);

    expect(outcome).toEqual({ isOk: true });
    expect(verifyPassword).toHaveBeenCalledWith("encrypted", "right");
    expect(write).toHaveBeenCalledOnce();
  });

  it("never writes with a wrong password", async () => {
    verifyPassword.mockResolvedValue(false);
    const write = vi.fn();

    const outcome = await confirmAndWrite("wrong", write);

    expect(outcome).toEqual({
      isOk: false,
      field: "password",
      code: "wrongPassword",
    });
    expect(write).not.toHaveBeenCalled();
  });

  it("reports a missing wallet without checking", async () => {
    getSetting.mockResolvedValue(null);

    const outcome = await confirmAndWrite("any", vi.fn());

    expect(outcome).toMatchObject({ isOk: false, code: "noWallet" });
    expect(verifyPassword).not.toHaveBeenCalled();
  });

  it("maps a contract revert to its error name", async () => {
    verifyPassword.mockResolvedValue(true);
    const write = vi
      .fn()
      .mockRejectedValue(new PoolError(PoolErrorName.REPORT_IS_HELD));

    expect(await confirmAndWrite("right", write)).toEqual({
      isOk: false,
      field: "general",
      code: PoolErrorName.REPORT_IS_HELD,
    });
  });

  it("keeps the text of an unexpected failure", async () => {
    verifyPassword.mockResolvedValue(true);

    expect(
      await confirmAndWrite(
        "right",
        vi.fn().mockRejectedValue(new Error("boom")),
      ),
    ).toEqual({
      isOk: false,
      field: "general",
      code: "unexpected",
      detail: "boom",
    });
  });
});
