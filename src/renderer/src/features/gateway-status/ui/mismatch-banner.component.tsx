import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { CrossCheckMismatch } from "@bridge/types";
import { useGatewayStatus } from "@/shared/model";
import { dismissMismatch } from "../api/gateway.service";
import { formatMismatchValue } from "../model/mismatch-value";
import { ACTION_BUTTON, TONE_WARNING } from "./banner-styles";

/**
 * Design 1.3: two gateways disagreed, the app switched away from the
 * selected one. Shows both servers by id and both values until dismissed.
 * @param props.mismatch - The mismatch main reported.
 * @returns The banner.
 */
export function MismatchBanner({
  mismatch,
}: {
  readonly mismatch: CrossCheckMismatch;
}): JSX.Element {
  const { t } = useTranslation(["node"]);
  const setStatus = useGatewayStatus((state) => state.setStatus);
  const [isDismissing, setIsDismissing] = useState(false);
  const selected = formatMismatchValue(mismatch.kind, mismatch.selectedValue);
  const other = formatMismatchValue(mismatch.kind, mismatch.otherValue);

  const dismiss = async (): Promise<void> => {
    setIsDismissing(true);
    try {
      await dismissMismatch();
      const current = useGatewayStatus.getState().status;
      if (current !== null) setStatus({ ...current, mismatch: null });
    } catch (err) {
      console.error("[gateway] Dismiss failed", err);
    } finally {
      setIsDismissing(false);
    }
  };

  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm border-b shrink-0 ${TONE_WARNING}`}
    >
      <p
        className="flex-1 min-w-0 font-medium break-words"
        title={`${selected.full} / ${other.full}`}
      >
        {t("node:gateway.banner.mismatch", {
          what: t(`node:gateway.mismatchKind.${mismatch.kind}`),
          selected: mismatch.selectedId,
          selectedValue: selected.text,
          other: mismatch.otherId,
          otherValue: other.text,
        })}
      </p>
      <button
        type="button"
        onClick={() => void dismiss()}
        disabled={isDismissing}
        className={ACTION_BUTTON}
      >
        {t("node:gateway.dismiss")}
      </button>
    </div>
  );
}
