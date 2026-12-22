import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidatorRunState } from "../../bridge/validator-keys";
import { createValidatorPower, type ValidatorPower } from "./validatorPower";

const MINUTE_MS = 60_000;

describe("validator power", () => {
  let nowMs: number;
  let power: ValidatorPower;
  const blocker = { start: vi.fn(() => 7), stop: vi.fn() };
  const onSleepReport = vi.fn();

  const sleep = (ms: number): void => {
    power.suspend();
    nowMs += ms;
    power.resume();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    nowMs = 1_000_000;
    power = createValidatorPower({ blocker, now: () => nowMs, onSleepReport });
  });

  it("blocks suspension once while the validator runs, and lets go after", () => {
    power.setState(ValidatorRunState.WAITING_FOR_SYNC);
    power.setState(ValidatorRunState.ACTIVE);
    expect(blocker.start).toHaveBeenCalledOnce();
    expect(blocker.stop).not.toHaveBeenCalled();

    power.setState(ValidatorRunState.BLOCKED);
    power.setState(null);
    expect(blocker.stop).toHaveBeenCalledExactlyOnceWith(7);
  });

  it("reports how long a sleep took, once", () => {
    power.setState(ValidatorRunState.ACTIVE);
    sleep(90 * MINUTE_MS);

    expect(onSleepReport).toHaveBeenCalledOnce();
    expect(power.takeSleepMs()).toBe(90 * MINUTE_MS);
    expect(power.takeSleepMs()).toBeNull();
  });

  it("adds up sleeps that nobody has seen yet", () => {
    power.setState(ValidatorRunState.ACTIVE);
    sleep(10 * MINUTE_MS);
    sleep(5 * MINUTE_MS);

    expect(power.takeSleepMs()).toBe(15 * MINUTE_MS);
  });

  it("measures from the first suspend and ignores further resumes", () => {
    power.setState(ValidatorRunState.ACTIVE);
    power.suspend();
    nowMs += 2 * MINUTE_MS;
    power.suspend();
    nowMs += 3 * MINUTE_MS;
    power.resume();
    power.resume();

    expect(onSleepReport).toHaveBeenCalledOnce();
    expect(power.takeSleepMs()).toBe(5 * MINUTE_MS);
  });

  it("says nothing about a short sleep or one without a running validator", () => {
    sleep(90 * MINUTE_MS);
    power.setState(ValidatorRunState.HELD);
    sleep(90 * MINUTE_MS);
    power.setState(ValidatorRunState.ACTIVE);
    sleep(MINUTE_MS - 1);

    expect(onSleepReport).not.toHaveBeenCalled();
    expect(power.takeSleepMs()).toBeNull();
  });
});
