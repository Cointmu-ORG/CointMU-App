import { isAddress } from "ethers";
import type { Announcement } from "../../bridge/types";
import type { MandatoryUpdate } from "../../bridge/update-notice";
import type { NetworkId } from "../network/networkProfiles";
import type { AppStore } from "../store/appStore";
import {
  selectMandatoryUpdate,
  type MandatoryUpdateItem,
} from "./mandatoryUpdate";
import {
  FeedRejectedError,
  selectVisibleAnnouncements,
  verifySignedFeed,
  type FeedItem,
} from "./announcementFeed";

const MS_PER_HOUR = 3_600_000;
const FETCH_INTERVAL_MS = 3 * MS_PER_HOUR;
const FETCH_TIMEOUT_MS = 15_000;
// The feed holds only live items; a body this large is not a feed.
const MAX_FEED_BYTES = 256 * 1024;
const DISMISSED_KEY = "announcements.dismissed";
/** Telemetry reason for a request that failed before verification. */
export const FETCH_FAILED = "fetch_failed";
/** Telemetry reason for a build whose feed URL or signer is malformed. */
export const BAD_CONFIG = "bad_config";

/** Where the feed is served and who must have signed it (build-time env). */
export interface AnnouncementConfig {
  readonly feedUrl: string;
  readonly signerAddress: string;
}

export interface AnnouncementDeps {
  readonly config: AnnouncementConfig;
  readonly store: AppStore;
  readonly appVersion: string;
  /** Receives every failure reason; logging and telemetry live there. */
  readonly onFailure: (reason: string, error: unknown) => void;
  readonly fetchFeed?: typeof fetch;
  readonly now?: () => number;
}

export interface AnnouncementService {
  /** Fetches and verifies the feed once; failures keep the last good feed. */
  refresh: () => Promise<void>;
  /** @returns The announcements to show now. */
  list: () => Announcement[];
  /** Hides a dismissible announcement for good; anything else is ignored. */
  dismiss: (id: unknown) => void;
  /** @returns The update the last good feed demands of this app, or null. */
  mandatoryUpdate: (profile: NetworkId) => MandatoryUpdate | null;
  /** Fetches now and every 3 hours. */
  start: () => void;
  stop: () => void;
}

/**
 * @param feedUrl - MAIN_VITE_ANNOUNCE_FEED_URL.
 * @param signerAddress - MAIN_VITE_ANNOUNCE_SIGNER.
 * @returns The config; null when both are empty (announcements off).
 * @throws When only one is set, the URL is not https, or the signer is not an
 *   address.
 */
export function parseAnnouncementConfig(
  feedUrl: string | undefined,
  signerAddress: string | undefined,
): AnnouncementConfig | null {
  if (!feedUrl && !signerAddress) return null;
  if (URL.parse(feedUrl ?? "")?.protocol !== "https:") {
    throw new Error("MAIN_VITE_ANNOUNCE_FEED_URL must be an https URL");
  }
  if (!signerAddress || !isAddress(signerAddress)) {
    throw new Error("MAIN_VITE_ANNOUNCE_SIGNER must be a 0x address");
  }
  return { feedUrl: feedUrl as string, signerAddress };
}

/**
 * Reads a response body as UTF-8, giving up as soon as it passes maxBytes:
 * a declared Content-Length over the limit is refused before reading, and
 * the stream is cancelled once the bytes received pass it.
 * @throws When the body is, or turns out to be, over maxBytes.
 */
async function readCappedText(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const declaredBytes = Number(response.headers.get("content-length"));
  if (declaredBytes > maxBytes) {
    await response.body?.cancel();
    throw new Error(
      `announcement feed: Content-Length ${declaredBytes} over ${maxBytes} bytes`,
    );
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let receivedBytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    receivedBytes += value.byteLength;
    if (receivedBytes > maxBytes) {
      await reader.cancel();
      throw new Error(`announcement feed: body over ${maxBytes} bytes`);
    }
    text += decoder.decode(value, { stream: true });
  }
}

async function fetchFeedBody(
  feedUrl: string,
  fetchFeed: typeof fetch,
): Promise<unknown> {
  const response = await fetchFeed(feedUrl, {
    headers: { "User-Agent": "CointMU-Desktop" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`announcement feed: HTTP ${response.status}`);
  }
  return JSON.parse(await readCappedText(response, MAX_FEED_BYTES));
}

/**
 * Keeps the verified feed in memory and the dismissed ids in the store.
 * Fetches nothing until refresh() or start().
 * @param deps - Config, store and replaceable clock/fetch.
 * @returns The service.
 */
export function createAnnouncementService(
  deps: AnnouncementDeps,
): AnnouncementService {
  const { config, store, appVersion, onFailure } = deps;
  const fetchFeed = deps.fetchFeed ?? fetch;
  const now = deps.now ?? Date.now;
  let items: readonly FeedItem[] = [];
  let mandatoryUpdates: readonly MandatoryUpdateItem[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;

  const dismissedIds = (): string[] => {
    const stored: unknown = store.get(DISMISSED_KEY);
    return Array.isArray(stored)
      ? stored.filter((id): id is string => typeof id === "string")
      : [];
  };

  const refresh = async (): Promise<void> => {
    try {
      const body = await fetchFeedBody(config.feedUrl, fetchFeed);
      const feed = verifySignedFeed(body, config.signerAddress, now());
      items = feed.items;
      mandatoryUpdates = feed.mandatoryUpdates;
      // The feed holds only live items: an id gone from it has ended or been
      // withdrawn, so its dismissal is no longer needed.
      const liveIds = new Set(items.map((item) => item.id));
      store.set(
        DISMISSED_KEY,
        dismissedIds().filter((id) => liveIds.has(id)),
      );
    } catch (err) {
      onFailure(
        err instanceof FeedRejectedError ? err.reason : FETCH_FAILED,
        err,
      );
    }
  };

  return {
    refresh,
    list: () =>
      selectVisibleAnnouncements(items, {
        nowMs: now(),
        appVersion,
        dismissedIds: new Set(dismissedIds()),
      }),
    dismiss: (id) => {
      const item = items.find((candidate) => candidate.id === id);
      if (!item?.isDismissible) return;
      const dismissed = dismissedIds();
      if (!dismissed.includes(item.id)) {
        store.set(DISMISSED_KEY, [...dismissed, item.id]);
      }
    },
    mandatoryUpdate: (profile) =>
      selectMandatoryUpdate(mandatoryUpdates, { profile, appVersion }),
    start: () => {
      if (timer) return;
      void refresh();
      timer = setInterval(() => void refresh(), FETCH_INTERVAL_MS);
    },
    stop: () => {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
