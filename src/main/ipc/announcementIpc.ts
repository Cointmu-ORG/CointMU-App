import { app, ipcMain } from "electron";
import { ANNOUNCEMENT_CHANNELS } from "../../bridge/ipc-channels";
import {
  createAnnouncementService,
  parseAnnouncementConfig,
  type AnnouncementConfig,
} from "../announcements/announcementService";
import { reportAnnouncementFailure } from "../diagnostics/announcementReporting";
import type { AppStore } from "../store/appStore";

const BAD_CONFIG = "bad_config";

function readConfig(): AnnouncementConfig | null {
  try {
    return parseAnnouncementConfig(
      import.meta.env.MAIN_VITE_ANNOUNCE_FEED_URL,
      import.meta.env.MAIN_VITE_ANNOUNCE_SIGNER,
    );
  } catch (err) {
    console.warn(`[announcements] Off: ${(err as Error).message}`);
    reportAnnouncementFailure(BAD_CONFIG);
    return null;
  }
}

/**
 * Registers the announcement list and dismiss handlers, and starts fetching
 * the signed feed when the build set its URL and signer. Without them the
 * list is always empty. A failure never reaches the renderer.
 * @param store - Holds the dismissed announcement ids.
 */
export function registerAnnouncementHandlers(store: AppStore): void {
  const config = readConfig();
  if (!config) {
    ipcMain.handle(ANNOUNCEMENT_CHANNELS.LIST, () => []);
    ipcMain.handle(ANNOUNCEMENT_CHANNELS.DISMISS, () => undefined);
    return;
  }
  const service = createAnnouncementService({
    config,
    store,
    appVersion: app.getVersion(),
    onFailure: (reason, err) => {
      console.warn(
        `[announcements] Feed ignored (${reason}): ${(err as Error).message}`,
      );
      reportAnnouncementFailure(reason);
    },
  });
  ipcMain.handle(ANNOUNCEMENT_CHANNELS.LIST, () => service.list());
  ipcMain.handle(ANNOUNCEMENT_CHANNELS.DISMISS, (_, id: unknown) =>
    service.dismiss(id),
  );
  app.on("before-quit", () => service.stop());
  service.start();
}
