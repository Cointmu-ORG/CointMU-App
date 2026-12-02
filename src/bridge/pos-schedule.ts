/**
 * When the PoW to PoS notice appears and when the switch happens. Main
 * computes the effective schedule (these defaults, or a verified override
 * from the signed announcement feed) and the renderer only displays it.
 */

/** Default notice start: 2026-12-05 00:00 WIB (UTC+7), fixed by the owner. */
export const NOTICE_START_MS = Date.parse("2026-12-05T00:00:00+07:00");

/** Default switch to Proof of Stake: 50 days after the notice starts. */
export const SWITCH_AT_MS = Date.parse("2027-01-24T00:00:00+07:00");

/** The effective PoW to PoS schedule, in epoch milliseconds. */
export interface PosSchedule {
  readonly noticeStartMs: number;
  /** Null when the switch is postponed and its date is to be announced. */
  readonly switchAtMs: number | null;
}

/** The schedule shipped with this build, used until main says otherwise. */
export const DEFAULT_POS_SCHEDULE: PosSchedule = Object.freeze({
  noticeStartMs: NOTICE_START_MS,
  switchAtMs: SWITCH_AT_MS,
});
