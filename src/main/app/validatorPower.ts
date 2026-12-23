/**
 * Power while the validator runs (design 3.7, phase 15 O9): keeps the system
 * from idle sleep, and measures the sleeps that happen anyway (a closed lid,
 * the user's Sleep).
 */
import { powerMonitor, powerSaveBlocker } from "electron";
import {
  isValidatorRunning,
  type ValidatorRunState,
} from "../../bridge/validator-keys";

/** A shorter sleep costs a few duties at most and is not worth a message. */
const MIN_REPORTED_SLEEP_MS = 60_000;

export interface ValidatorPowerDeps {
  readonly blocker: {
    readonly start: () => number;
    readonly stop: (id: number) => void;
  };
  /** Wall clock: it goes on while the computer sleeps. */
  readonly now: () => number;
  /** A sleep is waiting to be shown (takeSleepMs). */
  readonly onSleepReport: () => void;
}

export interface ValidatorPower {
  readonly setState: (state: ValidatorRunState | null) => void;
  readonly suspend: () => void;
  readonly resume: () => void;
  /** @returns The sleep nobody has seen yet, once; null when there is none. */
  readonly takeSleepMs: () => number | null;
}

/** @param deps - See ValidatorPowerDeps. */
export function createValidatorPower(deps: ValidatorPowerDeps): ValidatorPower {
  let isRunning = false;
  let blockerId: number | null = null;
  let suspendedAtMs: number | null = null;
  let unseenMs = 0;

  return {
    setState: (state) => {
      isRunning = isValidatorRunning(state);
      if (isRunning && blockerId === null) {
        blockerId = deps.blocker.start();
      } else if (!isRunning && blockerId !== null) {
        deps.blocker.stop(blockerId);
        blockerId = null;
      }
    },
    suspend: () => {
      if (isRunning) suspendedAtMs ??= deps.now();
    },
    // Windows can send more than one resume for one sleep.
    resume: () => {
      if (suspendedAtMs === null) return;
      const sleptMs = deps.now() - suspendedAtMs;
      suspendedAtMs = null;
      if (sleptMs < MIN_REPORTED_SLEEP_MS) return;
      unseenMs += sleptMs;
      deps.onSleepReport();
    },
    takeSleepMs: () => {
      if (unseenMs === 0) return null;
      const taken = unseenMs;
      unseenMs = 0;
      return taken;
    },
  };
}

/**
 * @param onSleepReport - See ValidatorPowerDeps.
 * @returns The power module on Electron's blocker and power events. Linux
 *   desktops without GNOME's or the freedesktop power service ignore the
 *   blocker silently (design 2.5).
 */
export function startValidatorPower(onSleepReport: () => void): ValidatorPower {
  const power = createValidatorPower({
    blocker: {
      start: () => powerSaveBlocker.start("prevent-app-suspension"),
      stop: (id) => powerSaveBlocker.stop(id),
    },
    now: Date.now,
    onSleepReport,
  });
  powerMonitor.on("suspend", power.suspend);
  powerMonitor.on("resume", power.resume);
  return power;
}
