/**
 * Which update notices apply now (design 6). They only inform: nothing here
 * stops a node or a validator.
 */
import { isDeepStrictEqual } from "node:util";
import {
  UpdateNoticeKind,
  type MandatoryUpdate,
  type UpdateNotice,
} from "../../bridge/update-notice";
import type { ForkCheck } from "../node/forkCheck";

export interface UpdateNoticeDeps {
  readonly checkForks: () => Promise<ForkCheck>;
  /** The signed feed's update for this app and profile, or null. */
  readonly mandatoryUpdate: () => MandatoryUpdate | null;
  readonly isFullMode: () => boolean;
  /** Hears each real change. */
  readonly onChange: (notices: readonly UpdateNotice[]) => void;
}

export interface UpdateNotices {
  readonly current: () => readonly UpdateNotice[];
  /** Checks the forks and publishes; a failed check keeps the last fork. */
  readonly poll: () => Promise<void>;
  /** Publishes again without a new fork check (a mode change). */
  readonly publish: () => void;
}

/**
 * @param deps - See UpdateNoticeDeps.
 * @returns The notices; empty until the first poll.
 */
export function createUpdateNotices(deps: UpdateNoticeDeps): UpdateNotices {
  let fork: ForkCheck["fork"] = null;
  let notices: readonly UpdateNotice[] = [];

  const publish = (): void => {
    const update = deps.mandatoryUpdate();
    const next: readonly UpdateNotice[] = [
      ...(fork !== null && deps.isFullMode()
        ? [{ kind: UpdateNoticeKind.FORK, fork }]
        : []),
      ...(update === null
        ? []
        : [{ kind: UpdateNoticeKind.MANDATORY, ...update }]),
    ];
    if (isDeepStrictEqual(next, notices)) return;
    notices = next;
    deps.onChange(next);
  };

  return {
    current: () => notices,
    poll: async () => {
      try {
        const check = await deps.checkForks();
        // Without a gateway's answer, a fork only a gateway named still counts.
        if (check.fork !== null || check.isGatewayChecked) fork = check.fork;
      } catch (err) {
        console.error("[update-notice] Fork check failed:", err);
      }
      publish();
    },
    publish,
  };
}
