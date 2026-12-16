import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { NodeRecoveryStage, type NodeRecoveryEvent } from "@bridge/types";
import { formatDateTime } from "@/shared/lib";
import { LogActions } from "@/shared/ui";
import { useNodeRecovery } from "../lib/node-recovery.hook";

const ATTENTION_STAGES: ReadonlySet<string> = new Set([
  NodeRecoveryStage.BLOCKED,
  NodeRecoveryStage.FAILED,
]);

const TONE_ATTENTION =
  "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-200 dark:border-red-900";
const TONE_PROGRESS =
  "bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-100 dark:border-amber-900";
const TONE_SUCCESS =
  "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-900";
const ACTION_BUTTON =
  "px-3 py-1 rounded-md border border-current font-medium hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";

/**
 * Picks the banner colour set for a recovery stage.
 * @param stage - The current recovery stage.
 * @returns Tailwind classes for background, text, and border.
 */
function resolveTone(stage: NodeRecoveryEvent["stage"]): string {
  if (ATTENTION_STAGES.has(stage)) return TONE_ATTENTION;
  if (stage === NodeRecoveryStage.RECOVERED) return TONE_SUCCESS;
  return TONE_PROGRESS;
}

/**
 * Resolves the i18n key of the suggested action for a stage, if any.
 * @param event - The current recovery event.
 * @returns The hint key, or null when the stage needs no action.
 */
function resolveHintKey(event: NodeRecoveryEvent): string | null {
  // A fork with no readable epoch has no date to show (R17 fails closed).
  if (event.fork && event.fork.atMs === null) {
    return "node:recovery.hint.FORK_UNSUPPORTED_UNKNOWN";
  }
  if (event.stage === NodeRecoveryStage.BLOCKED && event.reason) {
    return `node:recovery.hint.${event.reason}`;
  }
  if (event.stage === NodeRecoveryStage.FAILED) {
    return "node:recovery.hint.failed";
  }
  return null;
}

/**
 * @param event - The current recovery event.
 * @param language - i18n.language, for the date.
 * @returns The fork, epoch and date the FORK_UNSUPPORTED hints name.
 */
function forkOptions(
  event: NodeRecoveryEvent,
  language: string,
): Record<string, string | number> {
  const { fork } = event;
  if (!fork) return {};
  return {
    fork: fork.name,
    ...(fork.epoch === null ? {} : { epoch: fork.epoch }),
    ...(fork.atMs === null
      ? {}
      : { date: formatDateTime(fork.atMs, language) }),
  };
}

/**
 * Full-width banner reporting staged node recovery (retry, verify, quarantine,
 * resync) and blocking conditions, with a retry action when user input is needed.
 * @returns The banner, or null while the node is not in recovery.
 */
export function NodeRecoveryBanner(): JSX.Element | null {
  const { t, i18n } = useTranslation(["node"]);
  const { event, isRetrying, retry } = useNodeRecovery();
  if (!event) return null;

  const needsAttention = ATTENTION_STAGES.has(event.stage);
  const hintKey = resolveHintKey(event);

  return (
    <div
      role={needsAttention ? "alert" : "status"}
      aria-live={needsAttention ? "assertive" : "polite"}
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm border-b shrink-0 ${resolveTone(event.stage)}`}
    >
      <div className="flex-1 min-w-0">
        <p className="font-medium">
          {t(`node:recovery.stage.${event.stage}`, {
            attempt: event.attempt,
            maxAttempts: event.maxAttempts,
            backupName: event.backupName,
          })}
        </p>
        {hintKey && (
          <p className="opacity-90">
            {t(hintKey, {
              port: event.port,
              ...forkOptions(event, i18n.language),
            })}
          </p>
        )}
        {event.failureLine && (
          <p className="mt-1 text-xs opacity-90">
            <span className="font-medium">
              {t("node:recovery.cause", {
                kind: t(`node:recovery.kind.${event.failureKind}`, {
                  defaultValue: event.failureKind,
                }),
              })}
            </span>{" "}
            <code className="font-mono break-all">{event.failureLine}</code>
          </p>
        )}
      </div>
      {needsAttention && (
        <div className="flex flex-wrap items-center gap-2">
          <LogActions buttonClassName={ACTION_BUTTON} />
          <button
            type="button"
            onClick={() => void retry()}
            disabled={isRetrying}
            className={ACTION_BUTTON}
          >
            {isRetrying
              ? t("node:recovery.retrying")
              : t("node:recovery.retry")}
          </button>
        </div>
      )}
    </div>
  );
}
