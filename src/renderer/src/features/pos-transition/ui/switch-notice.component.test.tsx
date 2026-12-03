import type { JSX } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TransitionPhase } from "../lib/transition-phase";
import { MiningSwitchBanner, MiningSwitchBar } from "./switch-notice.component";
import { MiningSwitchMarker } from "./switch-marker.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? `${key}(${Object.values(options).join(",")})` : key,
    i18n: { language: "en" },
  }),
}));

const SWITCH_AT_MS = Date.parse("2027-01-24T00:00:00+07:00");
const clock = {
  current: {
    phase: TransitionPhase.COUNTDOWN as TransitionPhase,
    remaining: { days: 3, hours: 4, minutes: 5 },
    switchAtMs: SWITCH_AT_MS as number | null,
  },
};
vi.mock("../lib/transition-clock.hook", () => ({
  useTransitionClock: () => clock.current,
}));

const renderIn = (
  phase: TransitionPhase,
  node: JSX.Element,
  switchAtMs: number | null = SWITCH_AT_MS,
): string => {
  clock.current = { ...clock.current, phase, switchAtMs };
  return renderToStaticMarkup(node);
};

describe.each([
  ["MiningSwitchBanner", <MiningSwitchBanner key="banner" />],
  ["MiningSwitchBar", <MiningSwitchBar key="bar" />],
  ["MiningSwitchMarker", <MiningSwitchMarker key="marker" />],
])("%s", (_name, node) => {
  it("shows nothing before the notice starts", () => {
    expect(renderIn(TransitionPhase.HIDDEN, node)).toBe("");
  });
});

describe("MiningSwitchBanner", () => {
  it("counts down in days, hours and minutes, padded", () => {
    const html = renderIn(TransitionPhase.COUNTDOWN, <MiningSwitchBanner />);

    expect(html).toContain("posTransition.countdown(3,04,05)");
    expect(html).toContain("posTransition.whatChanges");
  });

  it("points to the announcements once the scheduled time has passed", () => {
    const html = renderIn(TransitionPhase.DUE, <MiningSwitchBanner />);

    expect(html).toContain("posTransition.dueTitle");
    expect(html).toContain("posTransition.dueBody");
    expect(html).not.toContain("posTransition.countdown");
  });

  it("shows a postponed switch with no date, countdown or due text", () => {
    const html = renderIn(TransitionPhase.TBA, <MiningSwitchBanner />, null);

    expect(html).toContain("posTransition.tbaTitle");
    expect(html).toContain("posTransition.tbaBody");
    expect(html).not.toContain("posTransition.countdown");
    expect(html).not.toContain("posTransition.due");
    expect(html).toContain("bg-accent/5");
  });
});

describe("MiningSwitchBar", () => {
  it("shows the compact countdown with a learn-more button", () => {
    const html = renderIn(TransitionPhase.COUNTDOWN, <MiningSwitchBar />);

    expect(html).toContain("posTransition.compact");
    expect(html).toContain("posTransition.learnMore");
  });

  it("shows the to-be-announced line with no countdown", () => {
    const html = renderIn(TransitionPhase.TBA, <MiningSwitchBar />, null);

    expect(html).toContain("posTransition.tbaCompact");
    expect(html).not.toContain("posTransition.countdown");
  });
});

describe("MiningSwitchMarker", () => {
  it("is an icon with an accessible label", () => {
    const html = renderIn(TransitionPhase.COUNTDOWN, <MiningSwitchMarker />);

    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="posTransition.marker(');
  });

  it("says the date is to be announced while the switch is postponed", () => {
    const html = renderIn(TransitionPhase.TBA, <MiningSwitchMarker />, null);

    expect(html).toContain('aria-label="posTransition.tbaMarker"');
  });
});
