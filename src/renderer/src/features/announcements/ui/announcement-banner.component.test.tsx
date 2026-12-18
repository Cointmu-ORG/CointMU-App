// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Announcement } from "@bridge/types";
import { AnnouncementBanner } from "./announcement-banner.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      options?.count === undefined ? key : `${key}(${options.count})`,
  }),
}));

const shown: { current: Announcement[] } = { current: [] };
const feed = { hasFeed: true };
vi.mock("../lib/announcements.hook", () => ({
  useAnnouncements: () => ({
    announcements: shown.current,
    hasFeed: feed.hasFeed,
    dismiss: vi.fn(),
  }),
}));

const announcement = (overrides: Partial<Announcement>): Announcement => ({
  id: "a1",
  type: "info",
  title: "Hello",
  message: "Body",
  link: null,
  isDismissible: true,
  ...overrides,
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = (announcements: Announcement[]): string => {
  shown.current = announcements;
  return renderToStaticMarkup(<AnnouncementBanner />);
};

describe("AnnouncementBanner", () => {
  beforeEach(() => {
    feed.hasFeed = true;
  });

  it("shows nothing without announcements", () => {
    expect(render([])).toBe("");
  });

  it("shows the static migration text when the feed is unreachable", () => {
    feed.hasFeed = false;

    const html = render([]);

    expect(html).toContain("common:announcement.migrationFallback");
    expect(html).not.toContain("common:announcement.dismiss");
  });

  it("the feed banner replaces the fallback when the feed answers", () => {
    const html = render([announcement({ title: "From the feed" })]);

    expect(html).toContain("From the feed");
    expect(html).not.toContain("common:announcement.migrationFallback");
  });

  it("colors by type and names the type for screen readers", () => {
    const html = render([announcement({ type: "update" })]);

    expect(html).toContain("bg-green-50");
    expect(html).toContain("common:announcement.type.update");
    expect(html).toContain("Hello");
    expect(html).toContain("common:announcement.dismiss");
  });

  it("shows a warning as an alert with no dismiss button", () => {
    const html = render([
      announcement({ type: "warning", isDismissible: false }),
    ]);

    expect(html).toContain('role="alert"');
    expect(html).toContain("bg-red-50");
    expect(html).not.toContain("common:announcement.dismiss");
  });

  it("links out only when the item has a link", () => {
    const link = "https://docs.cointmu.net/guide";

    expect(render([announcement({ link })])).toContain(`href="${link}"`);
    expect(render([announcement({})])).not.toContain("href=");
  });

  describe("with more than 3 announcements", () => {
    const feed = [
      announcement({ id: "i1", type: "info", title: "Info 1" }),
      announcement({ id: "u1", type: "update", title: "Update 1" }),
      announcement({ id: "i2", type: "info", title: "Info 2" }),
      announcement({
        id: "w1",
        type: "warning",
        title: "Warning 1",
        isDismissible: false,
      }),
      announcement({ id: "m1", type: "maintenance", title: "Maint 1" }),
    ];
    const titles = (container: HTMLElement): string[] =>
      [...container.querySelectorAll("p.font-medium")].map(
        (p) => p.textContent?.replace(/^.*: /, "") ?? "",
      );

    it("shows the 3 most urgent and folds the rest behind +N more, which expands and collapses", () => {
      shown.current = feed;
      const container = document.createElement("div");
      const root = createRoot(container);
      act(() => root.render(<AnnouncementBanner />));
      const toggle = (): HTMLButtonElement =>
        container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;

      expect(titles(container)).toEqual(["Warning 1", "Maint 1", "Update 1"]);
      expect(toggle().textContent).toBe("common:announcement.showMore(2)");
      expect(toggle().getAttribute("aria-expanded")).toBe("false");

      act(() => toggle().click());

      expect(titles(container)).toEqual([
        "Warning 1",
        "Maint 1",
        "Update 1",
        "Info 1",
        "Info 2",
      ]);
      expect(toggle().textContent).toBe("common:announcement.showLess");
      expect(toggle().getAttribute("aria-expanded")).toBe("true");

      act(() => toggle().click());

      expect(titles(container)).toHaveLength(3);
      act(() => root.unmount());
    });

    it("has no toggle with exactly 3", () => {
      expect(render(feed.slice(0, 3))).not.toContain("aria-expanded");
    });
  });
});
