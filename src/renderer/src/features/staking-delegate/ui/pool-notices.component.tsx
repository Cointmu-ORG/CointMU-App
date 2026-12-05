import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  PoolStatus,
  type ForcedExitState,
  type HeldReport,
  type PoolSummary,
} from "@/entities/staking-pool";
import { Notice } from "@/shared/ui";

interface PoolNoticesProps {
  status: PoolStatus;
  summary: PoolSummary;
  heldReport: HeldReport | null;
  forcedExits: ForcedExitState;
}

/**
 * Row F banners: report held (F1), deposits paused (F2) and forced exits
 * (F4), plus closed and delisted pools. Withdrawals and claims never stop,
 * so each banner says what still works.
 * @param props - The pool's status, summary, held report and exit state.
 * @returns The banners that apply, or nothing.
 */
export function PoolNotices({
  status,
  summary,
  heldReport,
  forcedExits,
}: PoolNoticesProps): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  const notices: JSX.Element[] = [];
  if (status === PoolStatus.CLOSED || status === PoolStatus.DELISTED) {
    notices.push(
      <Notice key="closed" tone="info" title={t("staking:notice.closedTitle")}>
        {t("staking:notice.closedBody")}
      </Notice>,
    );
  }
  if (summary.isReportHeld) {
    notices.push(
      <Notice key="held" tone="warning" title={t("staking:notice.heldTitle")}>
        {t("staking:notice.heldBody", {
          slot: heldReport?.refSlot ?? summary.lastReportRefSlot,
        })}
      </Notice>,
    );
  }
  if (summary.depositsPaused) {
    notices.push(
      <Notice key="paused" tone="info" title={t("staking:notice.pausedTitle")}>
        {t("staking:notice.pausedBody")}
      </Notice>,
    );
  }
  if (forcedExits.forcedExiting > 0) {
    notices.push(
      <Notice
        key="forced"
        tone="warning"
        title={t("staking:notice.forcedTitle")}
      >
        {t("staking:notice.forcedBody", { count: forcedExits.forcedExiting })}
      </Notice>,
    );
  }
  return notices.length > 0 ? <div className="space-y-3">{notices}</div> : null;
}
