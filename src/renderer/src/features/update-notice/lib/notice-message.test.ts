import { describe, expect, it } from "vitest";
import { UpdateNoticeKind, type UpdateNotice } from "@bridge/update-notice";
import { noticeMessageOf } from "./notice-message";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const NOW_MS = Date.parse("2026-12-23T12:00:00Z");

const fork = (atMs: number | null): UpdateNotice => ({
  kind: UpdateNoticeKind.FORK,
  fork: { name: "HEZE", epoch: atMs === null ? null : 10, atMs },
});
const mandatory = (deadlineMs: number): UpdateNotice => ({
  kind: UpdateNoticeKind.MANDATORY,
  minAppVersion: "2.1.0",
  deadlineMs,
});

describe("noticeMessageOf", () => {
  it.each([
    ["days", 3 * DAY_MS + HOUR_MS, "in 3 days"],
    ["hours under 2 days", 47 * HOUR_MS, "in 47 hours"],
    ["minutes under 2 hours", 90 * MINUTE_MS, "in 90 minutes"],
  ])("counts down in %s", (_label, leftMs, left) => {
    const message = noticeMessageOf(fork(NOW_MS + leftMs), NOW_MS, "en");

    expect(message.key).toBe("node:updateNotice.fork");
    expect(message.values).toMatchObject({ fork: "HEZE", left });
  });

  it("says when the fork has passed", () => {
    const message = noticeMessageOf(fork(NOW_MS - 2 * DAY_MS), NOW_MS, "en");

    expect(message.key).toBe("node:updateNotice.forkPassed");
    expect(message.values.left).toBe("2 days ago");
  });

  it("shows no time for a fork without one", () => {
    expect(noticeMessageOf(fork(null), NOW_MS, "en")).toEqual({
      key: "node:updateNotice.forkUnknown",
      values: { fork: "HEZE" },
    });
  });

  it.each([
    ["mandatory", NOW_MS + DAY_MS],
    ["mandatoryPassed", NOW_MS],
  ])("%s names the version", (key, deadlineMs) => {
    const message = noticeMessageOf(mandatory(deadlineMs), NOW_MS, "en");

    expect(message.key).toBe(`node:updateNotice.${key}`);
    expect(message.values.version).toBe("2.1.0");
  });
});
