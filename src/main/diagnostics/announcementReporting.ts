import * as Sentry from "@sentry/electron/main";
import { FeedRejectReason } from "../announcements/announcementFeed";
import { BAD_CONFIG, FETCH_FAILED } from "../announcements/announcementService";
import { BreadcrumbCategory } from "./eventAllowlist";

// The only reason codes sent; anything else goes out as OTHER_REASON.
const ALLOWED_REASONS: ReadonlySet<string> = new Set([
  ...Object.values(FeedRejectReason),
  FETCH_FAILED,
  BAD_CONFIG,
]);
const OTHER_REASON = "other";

const reportedReasons = new Set<string>();

/**
 * Records a failed announcement fetch or verification. Every failure is a
 * breadcrumb; each reason is reported once per run, so an offline machine
 * does not send a report every few hours. Only an allowlisted reason code is
 * sent.
 * @param reason - A FeedRejectReason, fetch_failed or bad_config.
 */
export function reportAnnouncementFailure(reason: string): void {
  const code = ALLOWED_REASONS.has(reason) ? reason : OTHER_REASON;
  const message = `announcement feed failed: ${code}`;
  Sentry.addBreadcrumb({
    category: BreadcrumbCategory.ANNOUNCEMENTS,
    level: "warning",
    message,
  });
  if (reportedReasons.has(code)) return;
  reportedReasons.add(code);
  Sentry.captureMessage(message, { level: "warning" });
}
