import { afterEach, describe, expect, it, vi } from "vitest";
import { NodeMode } from "../../bridge/types";
import type { AppStore } from "../store/appStore";

const showMessageBox = vi.hoisted(() =>
  vi.fn(async () => ({ response: 1, checkboxChecked: false })),
);
vi.mock("electron", () => ({ dialog: { showMessageBox } }));
const status = vi.hoisted(() => ({
  syncPercent: 40 as number | null,
  isWaiting: false,
}));
vi.mock("../geth/rpc/nodeStatus", () => ({
  readNodeStatus: async () => status,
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
  Object.assign(status, { syncPercent: 40, isWaiting: false });
});

describe("createQuitConfirmation", () => {
  it("does not ask in light mode, where nothing local syncs", async () => {
    setNodeMode(NodeMode.LIGHT);

    const isQuitting = await createQuitConfirmation(
      store,
      win,
      () => 8545,
      () => false,
    )();

    expect(isQuitting).toBe(true);
    expect(showMessageBox).not.toHaveBeenCalled();
  });

  it("asks in full mode while the node syncs", async () => {
    setNodeMode(NodeMode.FULL);

    const isQuitting = await createQuitConfirmation(
      store,
      win,
      () => 8545,
      () => false,
    )();

    expect(isQuitting).toBe(false);
    expect(showMessageBox).toHaveBeenCalledOnce();
  });

  it.each([
    ["asks while the node gets ready to sync", true, 1],
    ["does not ask once the node is in sync", false, 0],
  ])("%s", async (_name, isWaiting, questions) => {
    setNodeMode(NodeMode.FULL);
    Object.assign(status, { syncPercent: null, isWaiting });

    await createQuitConfirmation(
      store,
      win,
      () => 8545,
      () => false,
    )();

    expect(showMessageBox).toHaveBeenCalledTimes(questions);
  });

  it("always asks about a running validator, without a way to turn it off", async () => {
    setNodeMode(NodeMode.FULL);
    const off = { get: () => false, set: vi.fn() } as unknown as AppStore;

    const isQuitting = await createQuitConfirmation(
      off,
      win,
      () => 8545,
      () => true,
    )();

    expect(isQuitting).toBe(false);
    const [, options] = showMessageBox.mock.calls[0] as unknown as [
      unknown,
      Electron.MessageBoxOptions,
    ];
    expect(options.message).toBe(
      "Quitting stops your validator. It will miss duties until you open CointMU again.",
    );
    expect(options.checkboxLabel).toBeUndefined();
    expect(off.set).not.toHaveBeenCalled();
  });

  it("quits a running validator once the user confirms", async () => {
    setNodeMode(NodeMode.FULL);
    showMessageBox.mockResolvedValueOnce({
      response: 0,
      checkboxChecked: false,
    });

    expect(
      await createQuitConfirmation(
        store,
        win,
        () => 8545,
        () => true,
      )(),
    ).toBe(true);
  });
});
