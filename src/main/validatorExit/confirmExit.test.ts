import { describe, expect, it, vi } from "vitest";
import { confirmExit } from "./confirmExit";

const showMessageBox = vi.hoisted(() =>
  vi.fn<(options: Electron.MessageBoxOptions) => Promise<{ response: number }>>(
    async () => ({ response: 1 }),
  ),
);
vi.mock("electron", () => ({
  dialog: { showMessageBox },
  BrowserWindow: { getAllWindows: () => [] },
}));

const SUBJECT = {
  index: "77",
  pubkey: `0x${"ab".repeat(48)}`,
  withdrawalAddress: `0x${"11".repeat(20)}`,
};

describe("confirmExit", () => {
  it("shows the validator, its key and where the balance goes", async () => {
    await confirmExit(SUBJECT, null);

    const { detail } = showMessageBox.mock.lastCall![0];
    expect(detail).toContain(": 77");
    expect(detail).toContain(SUBJECT.pubkey);
    expect(detail).toContain(SUBJECT.withdrawalAddress);
    expect(detail).not.toContain("CMU");
  });

  it("shows the fee the wallet pays", async () => {
    await confirmExit(SUBJECT, "10000000000000000");

    expect(showMessageBox.mock.lastCall![0].detail).toContain("0.01 CMU");
  });

  it("goes on only with the exit button", async () => {
    showMessageBox.mockResolvedValueOnce({ response: 0 });
    expect(await confirmExit(SUBJECT, null)).toBe(true);
    expect(await confirmExit(SUBJECT, null)).toBe(false);
  });
});
