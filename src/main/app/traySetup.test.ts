import { beforeEach, describe, expect, it, vi } from "vitest";
import { CloseAction } from "../../bridge/setting-values";
import { ValidatorRunState } from "../../bridge/validator-keys";
import type { AppStore } from "../store/appStore";

const tray = vi.hoisted(() => ({
  isShown: false,
  onState: vi.fn<(state: string | null) => void>(),
}));
vi.mock("electron", () => ({ app: { quit: vi.fn() } }));
vi.mock("../geth/rpc/nodeStatus", () => ({ readNodeStatus: vi.fn() }));
vi.mock("../geth/process/ports", () => ({ getRpcPort: vi.fn() }));
vi.mock("./traySupport", () => ({
  detectTraySupport: vi.fn(async () => true),
}));
vi.mock("./tray", () => ({
  showTray: vi.fn(() => (tray.isShown = true)),
  hideTray: vi.fn(() => (tray.isShown = false)),
  isTrayShown: () => tray.isShown,
  onTrayValidatorState: (listener: (state: string | null) => void) => {
    tray.onState.mockImplementation(listener);
  },
}));

const { setupTray } = await import("./traySetup");
const { detectTraySupport } = await import("./traySupport");

let closeAction: CloseAction;
let isVisible: boolean;
let onShow: () => void;
const store = {
  get: () => closeAction,
  onDidChange: vi.fn(),
} as unknown as AppStore;
const win = {
  isDestroyed: () => false,
  isVisible: () => isVisible,
  on: (_: string, listener: () => void) => (onShow = listener),
} as unknown as Electron.BrowserWindow;

describe("setupTray", () => {
  beforeEach(() => {
    tray.isShown = false;
    closeAction = CloseAction.QUIT;
    isVisible = true;
  });

  it("follows the close button setting without a running validator", async () => {
    await setupTray(store, win);
    expect(tray.isShown).toBe(false);

    closeAction = CloseAction.TRAY;
    await setupTray(store, win);
    expect(tray.isShown).toBe(true);
  });

  it("shows the tray while the validator runs, whatever the setting says", async () => {
    await setupTray(store, win);

    tray.onState(ValidatorRunState.DOPPELGANGER);
    expect(tray.isShown).toBe(true);
    tray.onState(ValidatorRunState.HELD);
    expect(tray.isShown).toBe(false);
  });

  it("keeps the tray until a hidden window is back", async () => {
    await setupTray(store, win);
    tray.onState(ValidatorRunState.ACTIVE);
    isVisible = false;

    tray.onState(ValidatorRunState.NONE);
    expect(tray.isShown).toBe(true);

    isVisible = true;
    onShow();
    expect(tray.isShown).toBe(false);
  });

  it("does not put up a tray for a window that has yet to show", async () => {
    isVisible = false;
    await setupTray(store, win);
    expect(tray.isShown).toBe(false);
  });

  it("shows none where the desktop has no tray", async () => {
    vi.mocked(detectTraySupport).mockResolvedValueOnce(false);
    expect(await setupTray(store, win)).toBe(false);

    tray.onState(ValidatorRunState.ACTIVE);
    expect(tray.isShown).toBe(false);
  });
});
