import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Announcement } from "@bridge/types";
import { AnnouncementBanner } from "./announcement-banner.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const shown: { current: Announcement[] } = { current: [] };
vi.mock("../lib/announcements.hook", () => ({
  useAnnouncements: () => ({ announcements: shown.current, dismiss: vi.fn() }),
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

const render = (announcements: Announcement[]): string => {
  shown.current = announcements;
  return renderToStaticMarkup(<AnnouncementBanner />);
};

describe("AnnouncementBanner", () => {
  it("shows nothing without announcements", () => {
    expect(render([])).toBe("");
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
});
