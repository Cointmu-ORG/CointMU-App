import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ValidatorState } from "../model/validator-status";
import { ValidatorStatusPill } from "./validator-status-pill.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const pill = (state: ValidatorState, isOffline = false): string =>
  renderToStaticMarkup(
    <ValidatorStatusPill state={state} isOffline={isOffline} />,
  );

describe("ValidatorStatusPill", () => {
  it("shows Active in the success tone when online", () => {
    const html = pill(ValidatorState.ACTIVE);

    expect(html).toContain("staking:validator.state.active<");
    expect(html).toContain("bg-emerald-500");
  });

  it("shows Active · Offline in the warning tone when offline", () => {
    const html = pill(ValidatorState.ACTIVE, true);

    expect(html).toContain("staking:validator.state.activeOffline");
    expect(html).toContain("bg-amber-500");
  });

  it("shows Exiting, and Exiting · Offline when it misses duties", () => {
    expect(pill(ValidatorState.EXITING)).toContain(
      "staking:validator.state.exiting<",
    );
    const offline = pill(ValidatorState.EXITING, true);
    expect(offline).toContain("staking:validator.state.exitingOffline");
    expect(offline).toContain("bg-amber-500");
  });

  it("keeps Slashed in the danger tone whatever the liveness", () => {
    const html = pill(ValidatorState.SLASHED, true);

    expect(html).toContain("staking:validator.state.slashed<");
    expect(html).toContain("bg-red-500");
  });
});
