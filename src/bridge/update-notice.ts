/** Why the user must update CointMU (docs/node-architecture-2.0.md, section 6). */
import type { UnsupportedForkInfo } from "./types";

export const UpdateNoticeKind = {
  /** The network schedules a fork the pinned geth or Nimbus cannot run. */
  FORK: "fork",
  /** The maintainers' `mandatory-update` item of the signed feed. */
  MANDATORY: "mandatory",
} as const;

export type UpdateNoticeKind =
  (typeof UpdateNoticeKind)[keyof typeof UpdateNoticeKind];

/** The verified feed item, without the fields main already matched. */
export interface MandatoryUpdate {
  /** X.Y.Z */
  readonly minAppVersion: string;
  /** Unix ms. */
  readonly deadlineMs: number;
}

export type UpdateNotice =
  | {
      readonly kind: typeof UpdateNoticeKind.FORK;
      readonly fork: UnsupportedForkInfo;
    }
  | ({ readonly kind: typeof UpdateNoticeKind.MANDATORY } & MandatoryUpdate);

/** window.api.updateNotice */
export interface UpdateNoticeApi {
  /** The notices that apply now; none can be dismissed. */
  readonly list: () => Promise<readonly UpdateNotice[]>;
  /** @returns Unsubscribe. */
  readonly onChanged: (
    callback: (notices: readonly UpdateNotice[]) => void,
  ) => () => void;
  /** Opens the app's fixed release page in the browser. */
  readonly openReleasePage: () => Promise<void>;
}
