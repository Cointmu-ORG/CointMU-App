import { NOTICE_START_MS, type PosSchedule } from "../../bridge/pos-schedule";

/**
 * The optional `posSwitch` field of a verified announcement feed payload:
 * { "switchAt": "<ISO 8601>" | null, "noticeStartAt"?: "<ISO 8601>" }.
 * It moves the PoW to PoS switch without an app release.
 */

const DAY_MS = 86_400_000;
// A switch further out than this is a typo, not a plan.
const MAX_SWITCH_AHEAD_MS = 730 * DAY_MS;
// A switch this long before the feed was signed is a mistake, not news.
const MAX_SWITCH_BEHIND_MS = 30 * DAY_MS;
// Date, time and an explicit zone; Date.parse alone also takes "Feb 1 2027".
const ISO_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** What a feed's posSwitch field means for the schedule. */
export const PosSwitchKind = {
  /** No field: the build's default schedule applies. */
  ABSENT: "absent",
  /** A valid field: its schedule applies. */
  OVERRIDE: "override",
  /** A malformed field: ignored, the rest of the feed still counts. */
  INVALID: "invalid",
} as const;

export type PosSwitchResult =
  | { readonly kind: typeof PosSwitchKind.ABSENT }
  | {
      readonly kind: typeof PosSwitchKind.OVERRIDE;
      readonly schedule: PosSchedule;
    }
  | { readonly kind: typeof PosSwitchKind.INVALID; readonly detail: string };

/** The last applied override and the issuedAt of the feed that carried it. */
export interface StoredPosSwitch {
  readonly issuedAtMs: number;
  /** Null when that feed had no posSwitch: the default schedule applies. */
  readonly schedule: PosSchedule | null;
}

type Dict = Record<string, unknown>;

function asDict(value: unknown): Dict | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Dict)
    : null;
}

/** @returns Epoch ms of a strict ISO 8601 time with a zone, or NaN. */
function readIsoTime(value: unknown): number {
  if (typeof value !== "string") return Number.NaN;
  const match = ISO_TIME_PATTERN.exec(value);
  if (!match) return Number.NaN;
  // Date.parse rolls 2027-02-31 over to March; the calendar date must exist.
  const [, year, month, day] = match.map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  return calendar.getUTCMonth() === month - 1 && calendar.getUTCDate() === day
    ? Date.parse(value)
    : Number.NaN;
}

const invalid = (detail: string): PosSwitchResult => ({
  kind: PosSwitchKind.INVALID,
  detail,
});

function readSwitchAt(
  raw: unknown,
  issuedAtMs: number,
): number | null | string {
  if (raw === null) return null;
  const switchAtMs = readIsoTime(raw);
  if (!Number.isFinite(switchAtMs)) return "switchAt is not an ISO 8601 time";
  if (switchAtMs - issuedAtMs > MAX_SWITCH_AHEAD_MS) {
    return "switchAt is over 2 years after issuedAt";
  }
  if (issuedAtMs - switchAtMs > MAX_SWITCH_BEHIND_MS) {
    return "switchAt is over 30 days before issuedAt";
  }
  return switchAtMs;
}

/**
 * Validates the posSwitch field of a feed that already passed verifyFeed.
 * @param raw - The payload's posSwitch value; undefined when absent.
 * @param issuedAtMs - The verified feed's issuedAt.
 * @returns The override, ABSENT, or INVALID with the reason.
 */
export function parsePosSwitch(
  raw: unknown,
  issuedAtMs: number,
): PosSwitchResult {
  if (raw === undefined) return { kind: PosSwitchKind.ABSENT };
  const field = asDict(raw);
  if (!field || !("switchAt" in field)) {
    return invalid("posSwitch is not an object with switchAt");
  }
  const switchAtMs = readSwitchAt(field.switchAt, issuedAtMs);
  if (typeof switchAtMs === "string") return invalid(switchAtMs);
  if (field.noticeStartAt === undefined) {
    const noticeStartMs =
      switchAtMs === null
        ? NOTICE_START_MS
        : Math.min(NOTICE_START_MS, switchAtMs);
    return {
      kind: PosSwitchKind.OVERRIDE,
      schedule: { noticeStartMs, switchAtMs },
    };
  }
  const noticeStartMs = readIsoTime(field.noticeStartAt);
  if (!Number.isFinite(noticeStartMs)) {
    return invalid("noticeStartAt is not an ISO 8601 time");
  }
  if (switchAtMs !== null && noticeStartMs > switchAtMs) {
    return invalid("noticeStartAt is after switchAt");
  }
  return {
    kind: PosSwitchKind.OVERRIDE,
    schedule: { noticeStartMs, switchAtMs },
  };
}

function isSchedule(value: unknown): boolean {
  const schedule = asDict(value);
  if (!schedule || !Number.isFinite(schedule.noticeStartMs)) return false;
  if (schedule.switchAtMs === null) return true;
  return (
    Number.isFinite(schedule.switchAtMs) &&
    (schedule.noticeStartMs as number) <= (schedule.switchAtMs as number)
  );
}

/**
 * @param value - A value read from the store.
 * @returns Whether it is a StoredPosSwitch.
 */
export function isStoredPosSwitch(value: unknown): value is StoredPosSwitch {
  const stored = asDict(value);
  return (
    stored !== null &&
    Number.isFinite(stored.issuedAtMs) &&
    (stored.schedule === null || isSchedule(stored.schedule))
  );
}
