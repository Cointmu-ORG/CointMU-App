import { describe, expect, it } from "vitest";
import {
  Liveness,
  ValidatorState,
  isValidatorOffline,
} from "./validator-status";

describe("isValidatorOffline", () => {
  const view = (state: ValidatorState, liveness: Liveness) => ({
    state,
    liveness,
  });
  const missed = (missedCount: number) => ({ missedCount });

  it("is false for an active validator that is live and attested", () => {
    expect(
      isValidatorOffline(
        view(ValidatorState.ACTIVE, Liveness.ONLINE),
        missed(0),
      ),
    ).toBe(false);
  });

  it("is true for an active validator that is not live", () => {
    expect(
      isValidatorOffline(
        view(ValidatorState.ACTIVE, Liveness.OFFLINE),
        missed(0),
      ),
    ).toBe(true);
  });

  it("is true when liveness says live but recent attestations were missed", () => {
    expect(
      isValidatorOffline(
        view(ValidatorState.ACTIVE, Liveness.ONLINE),
        missed(1),
      ),
    ).toBe(true);
  });

  it("covers an exiting validator, which still has duties", () => {
    expect(
      isValidatorOffline(
        view(ValidatorState.EXITING, Liveness.OFFLINE),
        missed(2),
      ),
    ).toBe(true);
    expect(
      isValidatorOffline(
        view(ValidatorState.EXITING, Liveness.ONLINE),
        missed(0),
      ),
    ).toBe(false);
  });

  it.each([
    ValidatorState.SLASHED,
    ValidatorState.PENDING,
    ValidatorState.EXITED,
    ValidatorState.EJECTED,
  ])("is false for %s, which has no duties to miss", (state) => {
    expect(isValidatorOffline(view(state, Liveness.UNKNOWN), missed(2))).toBe(
      false,
    );
  });
});
