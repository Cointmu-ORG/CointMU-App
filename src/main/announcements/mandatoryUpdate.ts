import type { MandatoryUpdate } from "../../bridge/update-notice";
import { isNewerVersion, parseReleaseVersion } from "../app/macReleaseCheck";
import { NetworkId } from "../network/networkProfiles";

/** The feed item type that asks for an app update (design 6). */
const MANDATORY_UPDATE_TYPE = "mandatory-update";
const PROFILES: ReadonlySet<unknown> = new Set(Object.values(NetworkId));

/** A well-formed item, before it is matched against this app. */
export interface MandatoryUpdateItem extends MandatoryUpdate {
  readonly profile: NetworkId;
}

/** What decides whether an item applies. */
export interface MandatoryUpdateViewer {
  readonly profile: NetworkId;
  readonly appVersion: string;
}

/**
 * @param raw - One element of a verified payload's items.
 * @returns The item, or null for another type or a malformed one. Any other
 *   field, such as a link, is ignored.
 */
export function parseMandatoryUpdate(raw: unknown): MandatoryUpdateItem | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { type, minAppVersion, profile, deadline } = raw as Record<
    string,
    unknown
  >;
  if (type !== MANDATORY_UPDATE_TYPE) return null;
  if (typeof minAppVersion !== "string" || !parseReleaseVersion(minAppVersion))
    return null;
  if (!PROFILES.has(profile) || typeof deadline !== "string") return null;
  const deadlineMs = Date.parse(deadline);
  if (!Number.isFinite(deadlineMs)) return null;
  return { minAppVersion, profile: profile as NetworkId, deadlineMs };
}

/**
 * @param items - The verified feed's items.
 * @param viewer - This app's profile and version.
 * @returns The matching item with the earliest deadline, or null.
 */
export function selectMandatoryUpdate(
  items: readonly MandatoryUpdateItem[],
  viewer: MandatoryUpdateViewer,
): MandatoryUpdate | null {
  const [first] = items
    .filter(
      (item) =>
        item.profile === viewer.profile &&
        isNewerVersion(item.minAppVersion, viewer.appVersion),
    )
    .sort((a, b) => a.deadlineMs - b.deadlineMs);
  if (first === undefined) return null;
  return { minAppVersion: first.minAppVersion, deadlineMs: first.deadlineMs };
}
