import {
  DEFAULT_POS_SCHEDULE,
  type PosSchedule,
} from "../../bridge/pos-schedule";
import type { AppStore } from "../store/appStore";
import { MAX_CLOCK_SKEW_MS } from "./announcementFeed";
import {
  PosSwitchKind,
  isStoredPosSwitch,
  parsePosSwitch,
  type StoredPosSwitch,
} from "./posSwitch";

/** Where the last applied override and its feed's issuedAt are kept. */
export const POS_SWITCH_KEY = "announcements.posSwitch";
/** Telemetry reason for a verified feed whose posSwitch is malformed. */
export const BAD_POS_SWITCH = "bad_pos_switch";

/** The parts of a verified feed the schedule needs. */
export interface PosSwitchFeed {
  readonly issuedAtMs: number;
  readonly posSwitch: unknown;
}

export interface PosScheduleDeps {
  readonly store: AppStore;
  /** Receives why an override was ignored; logging and telemetry live there. */
  readonly onInvalid: (detail: string) => void;
  /** Receives the new effective schedule whenever it changes. */
  readonly onChange: (schedule: PosSchedule) => void;
  /** Receives why the stored override was dropped at startup; logs it. */
  readonly onDiscard: (detail: string) => void;
  readonly now?: () => number;
}

export interface PosScheduleService {
  /** @returns The effective schedule: the stored override or the build's. */
  get: () => PosSchedule;
  /** Applies the posSwitch of a feed that passed verifyFeed. */
  applyFeed: (feed: PosSwitchFeed) => void;
}

const isSameSchedule = (a: PosSchedule, b: PosSchedule): boolean =>
  a.noticeStartMs === b.noticeStartMs && a.switchAtMs === b.switchAtMs;

/**
 * Keeps the PoW to PoS schedule the verified feed set, in the store, so it
 * survives a restart and an offline feed. Only a feed issued after the
 * stored one may replace it (no rollback by replaying an older signed feed).
 * At startup a stored override from a feed issued further ahead of this
 * clock than verifyFeed allows is dropped, so it cannot block newer feeds.
 * @param deps - Store, callbacks and a replaceable clock.
 * @returns The service.
 */
export function createPosScheduleService(
  deps: PosScheduleDeps,
): PosScheduleService {
  const { store, onInvalid, onChange, onDiscard } = deps;
  const now = deps.now ?? Date.now;

  const readStored = (): StoredPosSwitch | null => {
    const stored: unknown = store.get(POS_SWITCH_KEY);
    return isStoredPosSwitch(stored) ? stored : null;
  };

  const startupStored = readStored();
  if (startupStored && startupStored.issuedAtMs - now() > MAX_CLOCK_SKEW_MS) {
    store.set(POS_SWITCH_KEY, null);
    onDiscard(
      `stored override issued at ${new Date(startupStored.issuedAtMs).toISOString()}, ahead of this clock`,
    );
  }

  const get = (): PosSchedule => readStored()?.schedule ?? DEFAULT_POS_SCHEDULE;

  return {
    get,
    applyFeed: ({ issuedAtMs, posSwitch }) => {
      const stored = readStored();
      if (stored && issuedAtMs <= stored.issuedAtMs) return;
      const result = parsePosSwitch(posSwitch, issuedAtMs);
      if (result.kind === PosSwitchKind.INVALID) {
        onInvalid(result.detail);
        return;
      }
      const before = get();
      const next: StoredPosSwitch = {
        issuedAtMs,
        schedule:
          result.kind === PosSwitchKind.OVERRIDE ? result.schedule : null,
      };
      store.set(POS_SWITCH_KEY, next);
      const after = get();
      if (!isSameSchedule(before, after)) onChange(after);
    },
  };
}
