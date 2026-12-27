import { describe, expect, it, vi } from "vitest";
import { ValidatorRunState } from "../../bridge/validator-keys";
import {
  buildTrayMenuTemplate,
  describeTrayStatus,
  describeValidatorLine,
} from "./tray";
import { fillText, parseShellText } from "./shellText";
import { detectTraySupport } from "./traySupport";
import { syncPercentOf } from "../node/nodeSyncView";
import type { ShellText } from "../../bridge/types";

vi.mock("electron", () => ({}));

const TEXT: ShellText = {
  trayOpen: "Open",
  trayQuit: "Quit",
  traySyncing: "Syncing {{percent}}%",
  trayWaiting: "Getting ready",
  traySynced: "Synced",
  trayOffline: "Offline",
  trayPeers: "Peers: {{count}}",
  quitConfirmTitle: "Quit",
  quitConfirmMessage: "Quit now?",
  quitConfirmDetail: "Syncing stops.",
  quitConfirmQuit: "Quit",
  quitConfirmCancel: "Cancel",
  quitConfirmNeverAsk: "Don't ask again",
  quitValidatorMessage: "Stops the validator.",
  quitValidatorDetail: "Waits 2 epochs.",
  trayStopWaiting: "Waiting to stop",
  fullDownloadTitle: "Full node mode",
  fullDownloadMessage: "Download?",
  fullDownloadDetail: "About {{size}}.",
  fullDownloadConfirm: "Download",
  fullDownloadCancel: "Cancel",
  depositTitle: "Deposit",
  depositMessage: "Send?",
  depositDetail: "Final.",
  depositWithdrawal: "To",
  depositKey: "Key",
  depositConfirm: "Send",
  depositCancel: "Cancel",
  exitTitle: "Exit",
  exitMessage: "Exit?",
  exitDetail: "Final.",
  exitIndex: "Validator",
  exitFee: "Fee",
  exitConfirm: "Exit",
  trayValidatorNone: "Validator: not running",
  trayValidatorWaitingForSync: "Validator: waiting for sync",
  trayValidatorDoppelganger: "Validator: checking",
  trayValidatorActive: "Validator: active",
  trayValidatorHeld: "Validator: held",
  trayValidatorBlocked: "Validator: blocked",
  trayValidatorMovedOut: "Validator: moved out",
  trayValidatorExited: "Validator: exited",
};

describe("describeValidatorLine", () => {
  it("shows no line without a key", () => {
    expect(describeValidatorLine(null, TEXT)).toBeNull();
  });

  it.each([
    [ValidatorRunState.NONE, "Validator: not running"],
    [ValidatorRunState.WAITING_FOR_SYNC, "Validator: waiting for sync"],
    [ValidatorRunState.DOPPELGANGER, "Validator: checking"],
    [ValidatorRunState.ACTIVE, "Validator: active"],
    [ValidatorRunState.HELD, "Validator: held"],
    [ValidatorRunState.BLOCKED, "Validator: blocked"],
    [ValidatorRunState.MOVED_OUT, "Validator: moved out"],
    [ValidatorRunState.EXITED, "Validator: exited"],
  ])("shows one line for %s", (state, line) => {
    expect(describeValidatorLine(state, TEXT)).toBe(line);
  });
});

describe("describeTrayStatus", () => {
  it("lists sync and peers, and no mining", () => {
    expect(
      describeTrayStatus(
        { isOnline: true, isWaiting: false, syncPercent: 42.9, peers: 3 },
        TEXT,
      ),
    ).toEqual(["Syncing 42%", "Peers: 3"]);
  });

  it("does not call a node synced that waits to sync", () => {
    expect(
      describeTrayStatus(
        { isOnline: true, isWaiting: true, syncPercent: null, peers: 0 },
        TEXT,
      ),
    ).toEqual(["Getting ready", "Peers: 0"]);
  });

  it("shows only offline when the node does not answer", () => {
    expect(
      describeTrayStatus(
        { isOnline: false, isWaiting: false, syncPercent: null, peers: null },
        TEXT,
      ),
    ).toEqual(["Offline"]);
  });
});

describe("buildTrayMenuTemplate", () => {
  it("offers Open and Quit, no mining action, and wires Quit to the normal quit", () => {
    const wired = {
      showWindow: vi.fn(),
      readStatus: vi.fn(),
      quit: vi.fn(),
    };
    const menu = buildTrayMenuTemplate(["Synced"], TEXT, wired);

    expect(menu.map((item) => item.label ?? item.type)).toEqual([
      "Synced",
      "separator",
      "Open",
      "separator",
      "Quit",
    ]);
    expect(menu[0].enabled).toBe(false);
    menu[2].click?.(
      {} as Electron.MenuItem,
      undefined,
      {} as Electron.KeyboardEvent,
    );
    expect(wired.showWindow).toHaveBeenCalledOnce();
    menu[4].click?.(
      {} as Electron.MenuItem,
      undefined,
      {} as Electron.KeyboardEvent,
    );
    expect(wired.quit).toHaveBeenCalledOnce();
  });
});

describe("detectTraySupport", () => {
  it("has a tray on Windows, none on macOS, and asks the bus on Linux", async () => {
    const probe = vi.fn(() => Promise.resolve(false));

    expect(await detectTraySupport("win32", probe)).toBe(true);
    expect(await detectTraySupport("darwin", probe)).toBe(false);
    expect(probe).not.toHaveBeenCalled();
    expect(await detectTraySupport("linux", probe)).toBe(false);
    expect(probe).toHaveBeenCalledOnce();
  });
});

describe("shell text", () => {
  it("accepts a complete payload and drops extra keys", () => {
    expect(parseShellText({ ...TEXT, extra: "x" })).toEqual(TEXT);
  });

  it("rejects a missing, non-string or oversized value", () => {
    expect(parseShellText({ ...TEXT, trayQuit: undefined })).toBeNull();
    expect(parseShellText({ ...TEXT, trayQuit: 1 })).toBeNull();
    expect(parseShellText({ ...TEXT, trayQuit: "x".repeat(401) })).toBeNull();
    expect(parseShellText(null)).toBeNull();
  });

  it("fills known placeholders and keeps unknown ones", () => {
    expect(fillText("{{a}} and {{b}}", { a: 1 })).toBe("1 and {{b}}");
  });
});

describe("syncPercentOf", () => {
  it("is null when synced or malformed, a percentage while syncing", () => {
    expect(syncPercentOf(false)).toBeNull();
    expect(syncPercentOf({ currentBlock: "0x0", highestBlock: "0x0" })).toBe(
      null,
    );
    expect(syncPercentOf({ currentBlock: "0x32", highestBlock: "0x64" })).toBe(
      50,
    );
  });
});
