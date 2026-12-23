import { ipcMain } from "electron";
import { UPDATE_NOTICE_CHANNELS } from "../../bridge/ipc-channels";
import type { UpdateNotice } from "../../bridge/update-notice";
import { LATEST_RELEASE_PAGE } from "../app/macReleaseCheck";
import { openReleasePage } from "../app/macUpdateNotice";

/**
 * Registers the notice read and the banner's button. The page is fixed here:
 * no URL comes from the renderer or the feed (design 6).
 * @param current - The notices that apply now.
 */
export function registerUpdateNoticeHandlers(
  current: () => readonly UpdateNotice[],
): void {
  ipcMain.handle(UPDATE_NOTICE_CHANNELS.LIST, () => current());
  ipcMain.handle(UPDATE_NOTICE_CHANNELS.OPEN_RELEASE_PAGE, () =>
    openReleasePage(LATEST_RELEASE_PAGE),
  );
}
