import { afterEach, describe, expect, it, vi } from "vitest";
import { NodeMode } from "../../bridge/types";
import type { AppStore } from "../store/appStore";

const showMessageBox = vi.hoisted(() =>
  vi.fn(async () => ({ response: 1, checkboxChecked: false })),
);
vi.mock("electron", () => ({ dialog: { showMessageBox } }));
vi.mock("../geth/rpc/nodeStatus", () => ({
  readNodeStatus: async () => ({ syncPercent: 40 }),
}));

const { createQuitConfirmation } = await import("./quitConfirmation");
const { setNodeMode } = await import("../network/nodeMode");

const store = { get: () => undefined, set: vi.fn() } as unknown as AppStore;
const win = {
  isDestroyed: () => false,
  isVisible: () => true,
} as unknown as Electron.BrowserWindow;

afterEach(() => {
  setNodeMode(NodeMode.LIGHT);
  showMessageBox.mockClear();
});

describe("createQuitConfirmation", () => {
  it("does not ask in light mode, where nothing local syncs", async () => {
    setNodeMode(NodeMode.LIGHT);

    const isQuitting = await createQuitConfirmation(store, win, () => 8545)();

    expect(isQuitting).toBe(true);
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it("asks in full mode while the node syncs", async () => {
    setNodeMode(NodeMode.FULL);

    const isQuitting = await createQuitConfirmation(store, win, () => 8545)();

    expect(isQuitting).toBe(false);
    expect(showMessageBox).toHaveBeenCalledOnce();
  });
});
