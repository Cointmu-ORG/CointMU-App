import { verifyMessage } from "ethers";
import { AnnouncementType, type Announcement } from "../../bridge/types";
import { isNewerVersion, parseReleaseVersion } from "../app/macReleaseCheck";
import {
  parseMandatoryUpdate,
  type MandatoryUpdateItem,
} from "./mandatoryUpdate";

/**
 * The signed announcement feed (spec: Cointmu-ORG/CointMU-Bot#22). The bot
 * serves {payload, signature, signer}; payload is the exact string it signed
 * with EIP-191 personal_sign, so it is verified before it is parsed.
 */

const FEED_VERSION = 1;
const DESKTOP_PLATFORM = "desktop";
const MS_PER_HOUR = 3_600_000;
// The bot re-signs at least hourly; an older feed may be a replay.
const MAX_FEED_AGE_MS = 24 * MS_PER_HOUR;
const MS_PER_MINUTE = 60_000;
// How far a feed's issuedAt may run ahead of this machine's clock. Covers an
// unsynced PC clock; a feed issued further ahead was signed with a clock that
// is wrong, or prepared in advance to outlive the 24 hour replay window.
export const MAX_CLOCK_SKEW_MS = 10 * MS_PER_MINUTE;
// Same prefixes as the bot's ANNOUNCE_LINK_ALLOWLIST default.
const OFFICIAL_LINK_PREFIXES: readonly string[] = [
  "https://docs.cointmu.net/",
  "https://github.com/Cointmu-ORG/",
];
const ANNOUNCEMENT_TYPES: ReadonlySet<string> = new Set(
  Object.values(AnnouncementType),
);

/** Why a whole feed was rejected; also the telemetry message. */
export const FeedRejectReason = {
  BAD_ENVELOPE: "bad_envelope",
  BAD_SIGNATURE: "bad_signature",
  BAD_PAYLOAD: "bad_payload",
  STALE: "stale",
  FUTURE: "future",
} as const;

export type FeedRejectReason =
  (typeof FeedRejectReason)[keyof typeof FeedRejectReason];

export class FeedRejectedError extends Error {
  constructor(
    readonly reason: FeedRejectReason,
    detail: string,
  ) {
    super(`announcement feed rejected (${reason}): ${detail}`);
    this.name = "FeedRejectedError";
  }
}

/** One verified item, before it is matched against this app. */
export interface FeedItem {
  readonly id: string;
  readonly type: AnnouncementType;
  readonly title: string;
  readonly message: string;
  readonly platforms: readonly string[];
  readonly minVersion: string | null;
  readonly maxVersion: string | null;
  readonly startAtMs: number;
  readonly endAtMs: number;
  readonly link: string | null;
  readonly isDismissible: boolean;
}

/** A feed whose signature, version and age passed verification. */
export interface VerifiedFeed {
  readonly items: FeedItem[];
  readonly mandatoryUpdates: readonly MandatoryUpdateItem[];
  readonly issuedAtMs: number;
}

/** What decides whether a verified item is shown now. */
export interface ViewerContext {
  readonly nowMs: number;
  readonly appVersion: string;
  readonly dismissedIds: ReadonlySet<string>;
}

type Dict = Record<string, unknown>;

function asDict(value: unknown): Dict | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Dict)
    : null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * @param url - An item's link.
 * @returns Whether it is https, written as the URL parser writes it, and
 *   under an official prefix (no credentials, port or dot segments).
 */
export function isOfficialLink(url: string): boolean {
  const parsed = URL.parse(url);
  return (
    parsed !== null &&
    parsed.href === url &&
    OFFICIAL_LINK_PREFIXES.some((prefix) => url.startsWith(prefix))
  );
}

/** @returns The version, or null when absent; undefined when malformed. */
function readVersion(value: unknown): string | null | undefined {
  if (value === undefined) return null;
  return typeof value === "string" && parseReleaseVersion(value)
    ? value
    : undefined;
}

/** @returns Epoch ms of an ISO 8601 time, or NaN. */
function readTime(value: unknown): number {
  return typeof value === "string" ? Date.parse(value) : Number.NaN;
}

/**
 * @param raw - One element of the payload's items.
 * @returns The item, or null when it breaks spec #22 (the rest of the feed
 *   still counts). A link off the official prefixes is dropped, not the item.
 */
export function parseFeedItem(raw: unknown): FeedItem | null {
  const item = asDict(raw);
  if (!item) return null;
  const { id, type, title, message, platforms, link } = item;
  const minVersion = readVersion(item.minVersion);
  const maxVersion = readVersion(item.maxVersion);
  const startAtMs = readTime(item.startAt);
  const endAtMs = readTime(item.endAt);
  const isValid =
    isNonEmptyString(id) &&
    typeof type === "string" &&
    ANNOUNCEMENT_TYPES.has(type) &&
    isNonEmptyString(title) &&
    typeof message === "string" &&
    Array.isArray(platforms) &&
    platforms.every((p) => typeof p === "string") &&
    minVersion !== undefined &&
    maxVersion !== undefined &&
    Number.isFinite(startAtMs) &&
    Number.isFinite(endAtMs) &&
    typeof item.dismissible === "boolean" &&
    (link === undefined || typeof link === "string");
  if (!isValid) return null;
  const announcementType = type as AnnouncementType;
  return {
    id,
    type: announcementType,
    title,
    message,
    platforms: platforms as string[],
    minVersion,
    maxVersion,
    startAtMs,
    endAtMs,
    link: typeof link === "string" && isOfficialLink(link) ? link : null,
    // Spec: a warning can never be dismissed, whatever the feed says.
    isDismissible:
      item.dismissible === true &&
      announcementType !== AnnouncementType.WARNING,
  };
}

function parsePayload(payload: string, nowMs: number): VerifiedFeed {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new FeedRejectedError(FeedRejectReason.BAD_PAYLOAD, "not JSON");
  }
  const feed = asDict(parsed);
  const issuedAtMs = readTime(feed?.issuedAt);
  if (
    !feed ||
    feed.version !== FEED_VERSION ||
    !Number.isFinite(issuedAtMs) ||
    !Array.isArray(feed.items)
  ) {
    throw new FeedRejectedError(
      FeedRejectReason.BAD_PAYLOAD,
      `not a version ${FEED_VERSION} feed`,
    );
  }
  if (nowMs - issuedAtMs > MAX_FEED_AGE_MS) {
    throw new FeedRejectedError(
      FeedRejectReason.STALE,
      `issued at ${String(feed.issuedAt)}`,
    );
  }
  if (issuedAtMs - nowMs > MAX_CLOCK_SKEW_MS) {
    throw new FeedRejectedError(
      FeedRejectReason.FUTURE,
      `issued at ${String(feed.issuedAt)}, ahead of this clock`,
    );
  }
  return {
    items: feed.items
      .map(parseFeedItem)
      .filter((item): item is FeedItem => item !== null),
    mandatoryUpdates: feed.items
      .map(parseMandatoryUpdate)
      .filter((item): item is MandatoryUpdateItem => item !== null),
    issuedAtMs,
  };
}

function recoverSigner(payload: string, signature: string): string {
  try {
    return verifyMessage(payload, signature);
  } catch {
    throw new FeedRejectedError(
      FeedRejectReason.BAD_SIGNATURE,
      "malformed signature",
    );
  }
}

/**
 * Verifies a served feed and reads it.
 * @param body - The parsed JSON response of GET /v1/announcements.
 * @param signerAddress - The admin address embedded at build time. The
 *   response's own `signer` field is ignored.
 * @param nowMs - The current time.
 * @returns The feed's well-formed items and issuedAt.
 * @throws FeedRejectedError when the envelope, signature or payload is bad,
 *   the feed was issued more than 24 hours ago, or more than 10 minutes ahead
 *   of nowMs.
 */
export function verifySignedFeed(
  body: unknown,
  signerAddress: string,
  nowMs: number,
): VerifiedFeed {
  const envelope = asDict(body);
  const payload = envelope?.payload;
  const signature = envelope?.signature;
  if (typeof payload !== "string" || typeof signature !== "string") {
    throw new FeedRejectedError(
      FeedRejectReason.BAD_ENVELOPE,
      "payload or signature missing",
    );
  }
  const recovered = recoverSigner(payload, signature);
  if (recovered.toLowerCase() !== signerAddress.toLowerCase()) {
    throw new FeedRejectedError(
      FeedRejectReason.BAD_SIGNATURE,
      `signed by ${recovered}`,
    );
  }
  return parsePayload(payload, nowMs);
}

/**
 * verifySignedFeed, for callers that need only the items.
 * @returns The feed's well-formed items.
 * @throws FeedRejectedError as verifySignedFeed does.
 */
export function verifyFeed(
  body: unknown,
  signerAddress: string,
  nowMs: number,
): FeedItem[] {
  return verifySignedFeed(body, signerAddress, nowMs).items;
}

function isForThisApp(item: FeedItem, context: ViewerContext): boolean {
  const { nowMs, appVersion } = context;
  return (
    item.platforms.includes(DESKTOP_PLATFORM) &&
    item.startAtMs <= nowMs &&
    nowMs < item.endAtMs &&
    !(item.minVersion && isNewerVersion(item.minVersion, appVersion)) &&
    !(item.maxVersion && isNewerVersion(appVersion, item.maxVersion))
  );
}

/**
 * @param items - Verified feed items.
 * @param context - Time, app version and the ids the user dismissed.
 * @returns The announcements to show now, in feed order. A dismissed id stays
 *   hidden only while the item can be dismissed.
 */
export function selectVisibleAnnouncements(
  items: readonly FeedItem[],
  context: ViewerContext,
): Announcement[] {
  return items
    .filter((item) => isForThisApp(item, context))
    .filter(
      (item) => !(item.isDismissible && context.dismissedIds.has(item.id)),
    )
    .map(({ id, type, title, message, link, isDismissible }) => ({
      id,
      type,
      title,
      message,
      link,
      isDismissible,
    }));
}
