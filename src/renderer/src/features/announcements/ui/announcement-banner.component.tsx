import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowUpCircle, Info, Wrench, X } from "lucide-react";
import {
  AnnouncementType,
  type Announcement,
  type AnnouncementType as AnnouncementTypeValue,
} from "@bridge/types";
import { useAnnouncements } from "../lib/announcements.hook";
import {
  MAX_VISIBLE_ANNOUNCEMENTS,
  orderAnnouncements,
} from "../lib/announcement-order";

// Spec colors (Cointmu-ORG/CointMU-Bot#22): info blue, update green,
// maintenance orange, warning red.
const TONE: Readonly<Record<AnnouncementTypeValue, string>> = {
  [AnnouncementType.INFO]:
    "bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/60 dark:text-blue-100 dark:border-blue-900",
  [AnnouncementType.UPDATE]:
    "bg-green-50 text-green-900 border-green-200 dark:bg-green-950/60 dark:text-green-100 dark:border-green-900",
  [AnnouncementType.MAINTENANCE]:
    "bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-100 dark:border-amber-900",
  [AnnouncementType.WARNING]:
    "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-200 dark:border-red-900",
};
const ICON = {
  [AnnouncementType.INFO]: Info,
  [AnnouncementType.UPDATE]: ArrowUpCircle,
  [AnnouncementType.MAINTENANCE]: Wrench,
  [AnnouncementType.WARNING]: AlertTriangle,
} as const;
const ICON_SIZE_PX = 18;
const DISMISS_ICON_SIZE_PX = 16;
const LIST_ID = "announcement-list";
const MIGRATION_FALLBACK_ID = "migration-fallback";
const ACTION =
  "rounded-md font-medium hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";

interface AnnouncementRowProps {
  readonly announcement: Announcement;
  readonly onDismiss: (id: string) => void;
}

function AnnouncementRow({
  announcement,
  onDismiss,
}: AnnouncementRowProps): JSX.Element {
  const { t } = useTranslation(["common"]);
  const { id, type, title, message, link, isDismissible } = announcement;
  const Icon = ICON[type];
  return (
    <div
      role={type === AnnouncementType.WARNING ? "alert" : "status"}
      className={`flex items-start gap-3 px-4 py-2 text-sm border-b ${TONE[type]}`}
    >
      <Icon
        className="shrink-0 mt-0.5"
        width={ICON_SIZE_PX}
        height={ICON_SIZE_PX}
        aria-hidden="true"
      />
      <div className="flex-1 min-w-0 break-words">
        <p className="font-medium">
          <span className="sr-only">
            {t(`common:announcement.type.${type}`)}:{" "}
          </span>
          {title}
        </p>
        {message && <p className="opacity-90 whitespace-pre-line">{message}</p>}
        {link && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-block mt-1 underline ${ACTION}`}
          >
            {t("common:announcement.learnMore")}
          </a>
        )}
      </div>
      {isDismissible && (
        <button
          type="button"
          onClick={() => onDismiss(id)}
          aria-label={t("common:announcement.dismiss")}
          className={`p-1 shrink-0 ${ACTION}`}
        >
          <X
            width={DISMISS_ICON_SIZE_PX}
            height={DISMISS_ICON_SIZE_PX}
            aria-hidden="true"
          />
        </button>
      )}
    </div>
  );
}

/**
 * App-wide banners for the admin announcements of the signed feed. Main
 * verifies the feed and picks what applies; this orders it (warnings first)
 * and folds everything past the third behind a "+N more" toggle.
 * @returns The banners, or null when there is nothing to show.
 */
export function AnnouncementBanner(): JSX.Element | null {
  const { t } = useTranslation(["common"]);
  const { announcements, hasFeed, dismiss } = useAnnouncements();
  const [isExpanded, setIsExpanded] = useState(false);
  if (announcements.length === 0) {
    if (hasFeed) return null;
    // Off campus or in a build without a feed: the migration notice still shows.
    return (
      <div className="shrink-0">
        <AnnouncementRow
          announcement={{
            id: MIGRATION_FALLBACK_ID,
            type: AnnouncementType.MAINTENANCE,
            title: t("common:announcement.migrationFallback"),
            message: "",
            link: null,
            isDismissible: false,
          }}
          onDismiss={dismiss}
        />
      </div>
    );
  }

  const ordered = orderAnnouncements(announcements);
  const hiddenCount = ordered.length - MAX_VISIBLE_ANNOUNCEMENTS;
  const shown = isExpanded
    ? ordered
    : ordered.slice(0, MAX_VISIBLE_ANNOUNCEMENTS);
  return (
    <div className="shrink-0">
      <div id={LIST_ID}>
        {shown.map((announcement) => (
          <AnnouncementRow
            key={announcement.id}
            announcement={announcement}
            onDismiss={dismiss}
          />
        ))}
      </div>
      {hiddenCount > 0 && (
        <div className="px-4 py-1 text-xs border-b bg-slate-50 text-slate-700 border-slate-200 dark:bg-gray-900 dark:text-gray-300 dark:border-gray-800">
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-controls={LIST_ID}
            onClick={() => setIsExpanded((value) => !value)}
            className={`px-1 ${ACTION}`}
          >
            {isExpanded
              ? t("common:announcement.showLess")
              : t("common:announcement.showMore", { count: hiddenCount })}
          </button>
        </div>
      )}
    </div>
  );
}
