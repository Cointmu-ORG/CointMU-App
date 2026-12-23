import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { UpdateNoticeKind, type UpdateNotice } from "@bridge/update-notice";
import {
  dispatchNotification,
  useNotificationStore,
} from "@/entities/notification";
import { noticeMessageOf } from "../lib/notice-message";
import { useUpdateNotices } from "./use-update-notices";

function noticeId(notice: UpdateNotice): string {
  return notice.kind === UpdateNoticeKind.FORK
    ? `${notice.kind}:${notice.fork.name}:${notice.fork.epoch}`
    : `${notice.kind}:${notice.minAppVersion}:${notice.deadlineMs}`;
}

/**
 * Sends one notification per notice and app run, so a user whose window is
 * hidden in the tray hears about it too.
 */
export function useUpdateNoticeNotification(): void {
  const { t, i18n } = useTranslation(["node"]);
  const notices = useUpdateNotices();
  const notified = useRef(new Set<string>());

  useEffect(() => {
    const fresh = notices.filter(
      (notice) => !notified.current.has(noticeId(notice)),
    );
    if (fresh.length === 0) return;
    fresh.forEach((notice) => notified.current.add(noticeId(notice)));
    const notify = async (): Promise<void> => {
      // The stored history would replace a notification added before it loads.
      await useNotificationStore.getState().hydrate();
      for (const notice of fresh) {
        const message = noticeMessageOf(notice, Date.now(), i18n.language);
        dispatchNotification(
          "info",
          t("node:updateNotice.title"),
          t(message.key, message.values),
        );
      }
    };
    notify().catch((err: unknown) => {
      console.error("[update-notice] Failed to notify", err);
    });
  }, [notices, t, i18n]);
}
