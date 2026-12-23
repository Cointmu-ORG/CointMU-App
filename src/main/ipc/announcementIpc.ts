import { app, ipcMain } from "electron";
import { ANNOUNCEMENT_CHANNELS } from "../../bridge/ipc-channels";
import {
  BAD_CONFIG,
  createAnnouncementService,
  parseAnnouncementConfig,
  type AnnouncementConfig,
  type AnnouncementService,
} from "../announcements/announcementService";
import { feedCollector } from "../announcements/feedCollector";
import { reportAnnouncementFailure } from "../diagnostics/announcementReporting";
import { parseTelemetryConfig } from "../diagnostics/telemetryConfig";
import { makePinnedFetch } from "../diagnostics/telemetryTransport";
import type { AppStore } from "../store/appStore";

interface FeedSetup {
  readonly config: AnnouncementConfig;
  readonly fetchFeed: typeof fetch;
}

function turnOff(message: string): null {
  console.warn(`[announcements] Off: ${message}`);
  reportAnnouncementFailure(BAD_CONFIG);
  return null;
}

function readConfig(): FeedSetup | null {
  let config: AnnouncementConfig | null;
  try {
    config = parseAnnouncementConfig(
      import.meta.env.MAIN_VITE_ANNOUNCE_FEED_URL,
      import.meta.env.MAIN_VITE_ANNOUNCE_SIGNER,
    );
  } catch (err) {
    return turnOff((err as Error).message);
  }
  if (!config) return null;
  const collector = feedCollector(
    config.feedUrl,
    parseTelemetryConfig({
      dsn: import.meta.env.MAIN_VITE_TELEMETRY_DSN,
      pins: import.meta.env.MAIN_VITE_TELEMETRY_PINS,
    }),
  );
  if (!collector) {
    return turnOff("the feed must be on the telemetry host, with its pin");
  }
  return { config, fetchFeed: makePinnedFetch(collector) };
}

/**
 * Registers the announcement list and dismiss handlers, and starts fetching
 * the signed feed when the build set its URL and signer, and the feed is on
 * the telemetry host (fetched through the pinned telemetry session). Without
 * them the list is always empty. A failure never reaches the renderer.
 * @param store - Holds the dismissed announcement ids.
 * @returns Reads the feed's mandatory update for a profile; always null when
 *   announcements are off.
 */
export function registerAnnouncementHandlers(
  store: AppStore,
): AnnouncementService["mandatoryUpdate"] {
  const setup = readConfig();
  if (!setup) {
    ipcMain.handle(ANNOUNCEMENT_CHANNELS.LIST, () => []);
    ipcMain.handle(ANNOUNCEMENT_CHANNELS.DISMISS, () => undefined);
    return () => null;
  }
  const service = createAnnouncementService({
    config: setup.config,
    fetchFeed: setup.fetchFeed,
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
  return service.mandatoryUpdate;
}
