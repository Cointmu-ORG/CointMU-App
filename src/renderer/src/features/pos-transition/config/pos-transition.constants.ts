/**
 * When the PoW to PoS notice appears: 2026-12-05 00:00 WIB (UTC+7).
 * Fixed by the owner; the staking build itself ships from mainv2.
 */
export const NOTICE_START_MS = Date.parse("2026-12-05T00:00:00+07:00");

/** The planned switch to Proof of Stake: 50 days after the notice starts. */
export const SWITCH_AT_MS = Date.parse("2027-01-24T00:00:00+07:00");

/** The countdown shows minutes, so a once-a-minute tick is enough. */
export const TRANSITION_TICK_INTERVAL_MS = 60_000;
