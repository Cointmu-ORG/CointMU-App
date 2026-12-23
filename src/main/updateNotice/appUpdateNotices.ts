/** The update notices with this install's profile, node mode and windows. */
import { BrowserWindow } from "electron";
import { UPDATE_NOTICE_CHANNELS } from "../../bridge/ipc-channels";
import type { AnnouncementService } from "../announcements/announcementService";
import { registerUpdateNoticeHandlers } from "../ipc/updateNoticeIpc";
import { getActiveProfile } from "../network/activeNetwork";
import { getNodeMode, NodeMode, onNodeModeChange } from "../network/nodeMode";
import { checkForks } from "../node/forkCheck";
import { createUpdateNotices } from "./updateNotices";

const POLL_INTERVAL_MS = 5 * 60_000;

/**
 * Registers the IPC handlers and starts the poll. Each change goes to every
 * window.
 * @param mandatoryUpdate - Reads the signed feed (registerAnnouncementHandlers).
 * @returns Stops the poll.
 */
export function startUpdateNotices(
  mandatoryUpdate: AnnouncementService["mandatoryUpdate"],
): () => void {
  const notices = createUpdateNotices({
    checkForks,
    mandatoryUpdate: () => mandatoryUpdate(getActiveProfile().id),
    isFullMode: () => getNodeMode() === NodeMode.FULL,
    onChange: (next) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send(UPDATE_NOTICE_CHANNELS.CHANGED, next);
        }
      }
    },
  });
  registerUpdateNoticeHandlers(notices.current);
  const stopModeListener = onNodeModeChange(notices.publish);
  void notices.poll();
  const timer = setInterval(() => void notices.poll(), POLL_INTERVAL_MS);
  return () => {
    clearInterval(timer);
    stopModeListener();
  };
}
