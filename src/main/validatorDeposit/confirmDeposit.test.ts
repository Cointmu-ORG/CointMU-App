import { describe, expect, it, vi } from "vitest";
import type { PreparedDeposit } from "../../bridge/validator-deposit";
import { confirmDeposit } from "./confirmDeposit";

const showMessageBox = vi.hoisted(() =>
  vi.fn<(options: Electron.MessageBoxOptions) => Promise<{ response: number }>>(
    async () => ({ response: 1 }),
  ),
);
vi.mock("electron", () => ({
  dialog: { showMessageBox },
  BrowserWindow: { getAllWindows: () => [] },
}));

const DEPOSIT: PreparedDeposit = {
  pubkey: `0x${"ab".repeat(48)}`,
  kind: "0x01",
  withdrawalAddress: `0x${"11".repeat(20)}`,
  transaction: {
    to: `0x${"22".repeat(20)}`,
    value: "32000000000000000000",
    data: "0x",
  },
};

describe("confirmDeposit", () => {
  it("shows the amount, contract, key and withdrawal address", async () => {
    await confirmDeposit(DEPOSIT);

    const { detail } = showMessageBox.mock.lastCall![0];
    expect(detail).toContain("32 CMU");
    expect(detail).toContain(DEPOSIT.transaction.to);
    expect(detail).toContain(DEPOSIT.pubkey);
    expect(detail).toContain(`${DEPOSIT.withdrawalAddress} (0x01)`);
  });

  it("goes on only with the deposit button; Enter and Escape cancel", async () => {
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    expect(await confirmDeposit(DEPOSIT)).toBe(true);
    showMessageBox.mockResolvedValueOnce({ response: 1 });
    expect(await confirmDeposit(DEPOSIT)).toBe(false);

    expect(showMessageBox.mock.lastCall![0]).toMatchObject({
      defaultId: 1,
      cancelId: 1,
    });
  });
});
