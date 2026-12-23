import { useEffect, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { UpdateNotice } from "@bridge/update-notice";
import { noticeMessageOf } from "../lib/notice-message";
import { useUpdateNotices } from "../model/use-update-notices";

const COUNTDOWN_TICK_MS = 60_000;

function openReleasePage(): void {
  window.api.updateNotice.openReleasePage().catch((err: unknown) => {
    console.error("[update-notice] Failed to open the release page", err);
  });
}

function NoticeRow({ notice }: { readonly notice: UpdateNotice }): JSX.Element {
  const { t, i18n } = useTranslation(["node"]);
  const [nowMs, setNowMs] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), COUNTDOWN_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const message = noticeMessageOf(notice, nowMs, i18n.language);
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm border-b bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-200 dark:border-red-900"
    >
      <p className="flex-1 min-w-0 font-medium">
        {t(message.key, message.values)}
      </p>
      <button
        type="button"
        onClick={openReleasePage}
        className="px-3 py-1 rounded-md border border-current font-medium hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
      >
        {t("node:updateNotice.openReleasePage")}
      </button>
    </div>
  );
}

/**
 * Full-width banner that asks for an app update before a fork or a deadline
 * (design 6). It has no dismiss button on purpose.
 * @returns One row per notice, or null without any.
 */
export function UpdateNoticeBanner(): JSX.Element | null {
  const notices = useUpdateNotices();
  if (notices.length === 0) return null;
  return (
    <div className="shrink-0">
      {notices.map((notice) => (
        <NoticeRow key={notice.kind} notice={notice} />
      ))}
    </div>
  );
}
