import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: {},
  ipcMain: { handle: vi.fn() },
  shell: { openExternal: vi.fn(async () => undefined) },
}));
// macUpdateNotice imports it for the quit path, which loads the whole node stack.
vi.mock("../app/appQuit", () => ({ setQuitFinisher: vi.fn() }));

import { ipcMain, shell } from "electron";
import { UPDATE_NOTICE_CHANNELS } from "../../bridge/ipc-channels";
import {
  UpdateNoticeKind,
  type UpdateNotice,
} from "../../bridge/update-notice";
import { registerUpdateNoticeHandlers } from "./updateNoticeIpc";

const NOTICES: readonly UpdateNotice[] = [
  { kind: UpdateNoticeKind.MANDATORY, minAppVersion: "2.1.0", deadlineMs: 1 },
];

function invoke(channel: string, ...args: unknown[]): unknown {
  const call = vi
    .mocked(ipcMain.handle)
    .mock.calls.find(([name]) => name === channel);
  if (call === undefined) throw new Error(`${channel} not registered`);
  return (call[1] as (...all: unknown[]) => unknown)({}, ...args);
}

describe("registerUpdateNoticeHandlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerUpdateNoticeHandlers(() => NOTICES);
  });

  it("answers the current notices", () => {
    expect(invoke(UPDATE_NOTICE_CHANNELS.LIST)).toEqual(NOTICES);
  });

  it("opens the fixed release page, whatever the renderer passes", async () => {
    await invoke(
      UPDATE_NOTICE_CHANNELS.OPEN_RELEASE_PAGE,
      "https://evil.example/",
    );

    expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith(
      "https://github.com/Cointmu-ORG/CointMU-App/releases/latest",
    );
  });
});
