import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportAnnouncementFailure } from "./announcementReporting";

const sentry = vi.hoisted(() => ({
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
}));
vi.mock("@sentry/electron/main", () => sentry);

describe("reportAnnouncementFailure", () => {
  beforeEach(() => {
    sentry.addBreadcrumb.mockClear();
    sentry.captureMessage.mockClear();
  });

  it("reports a future feed once per run, with a breadcrumb every time", () => {
    reportAnnouncementFailure("future");
    reportAnnouncementFailure("future");

    expect(sentry.addBreadcrumb).toHaveBeenCalledTimes(2);
    expect(sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(sentry.captureMessage).toHaveBeenCalledWith(
      "announcement feed failed: future",
      { level: "warning" },
    );
  });

  it("sends a malformed posSwitch override as its own reason", () => {
    reportAnnouncementFailure("bad_pos_switch");

    expect(sentry.captureMessage).toHaveBeenCalledWith(
      "announcement feed failed: bad_pos_switch",
      { level: "warning" },
    );
  });

  it("sends an unknown reason as other, never the text itself", () => {
    reportAnnouncementFailure("C:\\Users\\someone\\secret");

    expect(sentry.captureMessage).toHaveBeenCalledWith(
      "announcement feed failed: other",
      { level: "warning" },
    );
  });
});
