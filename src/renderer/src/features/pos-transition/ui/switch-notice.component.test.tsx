import type { JSX } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TransitionPhase } from "../lib/transition-phase";
import {
  MiningSwitchBanner,
  MiningSwitchBar,
  MiningSwitchMarker,
} from "./switch-notice.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? `${key}(${Object.values(options).join(",")})` : key,
    i18n: { language: "en" },
  }),
}));

const clock = {
  current: {
    phase: TransitionPhase.COUNTDOWN as TransitionPhase,
    remaining: { days: 3, hours: 4, minutes: 5 },
  },
};
vi.mock("../lib/transition-clock.hook", () => ({
  useTransitionClock: () => clock.current,
}));

const renderIn = (phase: TransitionPhase, node: JSX.Element): string => {
  clock.current = { ...clock.current, phase };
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

  it("asks for the staking update once the switch is due", () => {
    const html = renderIn(TransitionPhase.DUE, <MiningSwitchBanner />);

    expect(html).toContain("posTransition.dueTitle");
    expect(html).not.toContain("posTransition.countdown");
  });
});

describe("MiningSwitchBar", () => {
  it("shows the compact countdown with a learn-more button", () => {
    const html = renderIn(TransitionPhase.COUNTDOWN, <MiningSwitchBar />);

    expect(html).toContain("posTransition.compact");
    expect(html).toContain("posTransition.learnMore");
  });
});

describe("MiningSwitchMarker", () => {
  it("is an icon with an accessible label", () => {
    const html = renderIn(TransitionPhase.COUNTDOWN, <MiningSwitchMarker />);

    expect(html).toContain('role="img"');
    expect(html).toContain("aria-label=");
  });
});
