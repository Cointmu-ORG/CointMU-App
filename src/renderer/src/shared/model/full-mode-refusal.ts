import {
  SwitchRefusal,
  type NodeBlockReason,
  type UnsupportedForkInfo,
} from "@bridge/types";
import { formatDateTime } from "@/shared/lib";

/** An i18n key and its values. */
export interface RefusalMessage {
  readonly key: string;
  readonly values: Record<string, string | number>;
}

/**
 * The text for why full mode is off or the switch was refused, in the words
 * the recovery banner uses for the same reason (Tasks C3, C4).
 * @param refusal - The reason and, for FORK_UNSUPPORTED, the fork.
 * @param language - i18n.language, for the fork date.
 * @returns The message, or null when there is nothing to say (the user
 *   declined the download, or a confirmation is shown instead).
 */
export function refusalMessageOf(
  refusal: {
    readonly reason: NodeBlockReason | SwitchRefusal;
    readonly fork?: UnsupportedForkInfo;
  },
  language: string,
): RefusalMessage | null {
  const { reason, fork } = refusal;
  if (reason === SwitchRefusal.LOW_RESOURCES) {
    return {
      key: "settings:networkSettings.nodeMode.LOW_RESOURCES",
      values: {},
    };
  }
  if (
    reason === SwitchRefusal.DOWNLOAD_DECLINED ||
    reason === SwitchRefusal.NEEDS_CONFIRMATION
  ) {
    return null;
  }
  if (fork === undefined) {
    return { key: `node:recovery.hint.${reason}`, values: {} };
  }
  // A fork with no readable epoch has no date to show (R17 fails closed).
  if (fork.atMs === null) {
    return {
      key: "node:recovery.hint.FORK_UNSUPPORTED_UNKNOWN",
      values: { fork: fork.name },
    };
  }
  return {
    key: `node:recovery.hint.${reason}`,
    values: {
      fork: fork.name,
      ...(fork.epoch === null ? {} : { epoch: fork.epoch }),
      date: formatDateTime(fork.atMs, language),
    },
  };
}
