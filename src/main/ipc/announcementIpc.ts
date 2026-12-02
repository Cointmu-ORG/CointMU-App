import { app, BrowserWindow, ipcMain } from "electron";
import {
  ANNOUNCEMENT_CHANNELS,
  POS_SCHEDULE_CHANNELS,
} from "../../bridge/ipc-channels";
import {
  DEFAULT_POS_SCHEDULE,
  type PosSchedule,
} from "../../bridge/pos-schedule";
import {
  BAD_CONFIG,
  createAnnouncementService,
  parseAnnouncementConfig,
  type AnnouncementConfig,
} from "../announcements/announcementService";
import {
  BAD_POS_SWITCH,
  createPosScheduleService,
} from "../announcements/posScheduleService";
import { reportAnnouncementFailure } from "../diagnostics/announcementReporting";
import type { AppStore } from "../store/appStore";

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

function broadcastPosSchedule(schedule: PosSchedule): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(POS_SCHEDULE_CHANNELS.CHANGED, schedule);
  }
}

/**
 * Registers the announcement list and dismiss handlers and the PoS schedule
 * handler, and starts fetching the signed feed when the build set its URL
 * and signer. Without them the list is always empty and the schedule is the
 * build's. A failure never reaches the renderer.
 * @param store - Holds the dismissed announcement ids and the PoS override.
 */
export function registerAnnouncementHandlers(store: AppStore): void {
  const config = readConfig();
  if (!config) {
    ipcMain.handle(ANNOUNCEMENT_CHANNELS.LIST, () => []);
    ipcMain.handle(ANNOUNCEMENT_CHANNELS.DISMISS, () => undefined);
    ipcMain.handle(POS_SCHEDULE_CHANNELS.GET, () => DEFAULT_POS_SCHEDULE);
    return;
  }
  const schedule = createPosScheduleService({
    store,
    onInvalid: (detail) => {
      console.warn(`[announcements] posSwitch ignored: ${detail}`);
      reportAnnouncementFailure(BAD_POS_SWITCH);
    },
    onChange: broadcastPosSchedule,
    onDiscard: (detail) => {
      console.warn(`[announcements] posSwitch discarded: ${detail}`);
    },
  });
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
    onVerifiedFeed: schedule.applyFeed,
  });
  ipcMain.handle(ANNOUNCEMENT_CHANNELS.LIST, () => service.list());
  ipcMain.handle(ANNOUNCEMENT_CHANNELS.DISMISS, (_, id: unknown) =>
    service.dismiss(id),
  );
  ipcMain.handle(POS_SCHEDULE_CHANNELS.GET, () => schedule.get());
  app.on("before-quit", () => service.stop());
  service.start();
}
