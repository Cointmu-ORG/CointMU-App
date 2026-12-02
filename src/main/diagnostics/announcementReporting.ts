import * as Sentry from "@sentry/electron/main";
import { BreadcrumbCategory } from "./eventAllowlist";

const reportedReasons = new Set<string>();

/**
 * Records a failed announcement fetch or verification. Every failure is a
 * breadcrumb; each reason is reported once per run, so an offline machine
 * does not send a report every few hours. Only the reason code is sent.
 * @param reason - A FeedRejectReason, fetch_failed or bad_config.
 */
export function reportAnnouncementFailure(reason: string): void {
  const message = `announcement feed failed: ${reason}`;
  Sentry.addBreadcrumb({
    category: BreadcrumbCategory.ANNOUNCEMENTS,
    level: "warning",
    message,
  });
  if (reportedReasons.has(reason)) return;
  reportedReasons.add(reason);
  Sentry.captureMessage(message, { level: "warning" });
}
