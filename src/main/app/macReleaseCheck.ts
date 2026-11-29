/**
 * Release lookup for macOS builds that are not notarized (#164). Such a build
 * cannot install an update itself, so it only reads the latest release's
 * version from its latest-mac.yml and links to its page. It never goes
 * through electron-updater: even that one's check writes userData/.updaterId.
 */

const REPOSITORY_PATH = "/Cointmu-ORG/CointMU-App";
const RELEASES_PAGE_PATH_PREFIX = `${REPOSITORY_PATH}/releases/`;
const RELEASES_PAGE_PREFIX = `https://github.com${RELEASES_PAGE_PATH_PREFIX}`;
export const LATEST_RELEASE_PAGE = `${RELEASES_PAGE_PREFIX}latest`;
// /releases/latest skips drafts and prereleases. A release download, unlike
// api.github.com, has no 60 requests per hour limit per IP.
const LATEST_MAC_UPDATE_INFO = `${RELEASES_PAGE_PREFIX}latest/download/latest-mac.yml`;
const ALLOWED_PAGE_HOST = "github.com";
const RELEASE_CHECK_TIMEOUT_MS = 15_000;
// electron-builder writes the version as one top-level line; the rest of the
// file is never read.
const VERSION_LINE_RE = /^version: *(.*?) *$/gm;
// Releases are tagged vX.Y.Z; anything else is not a version to offer.
const RELEASE_VERSION_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

type Version = readonly [number, number, number];

/** The newer release a notice offers. */
export interface MacRelease {
  /** X.Y.Z, without the tag's "v". */
  readonly version: string;
  /** Its release page; always passes isAllowedReleasePageUrl. */
  readonly pageUrl: string;
}

/**
 * @param tag - A release tag or version (v1.9.3, 1.9.3).
 * @returns Its major, minor and patch, or null when it is not X.Y.Z.
 */
export function parseReleaseVersion(tag: string): Version | null {
  const match = RELEASE_VERSION_RE.exec(tag);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * @param candidate - The release's version.
 * @param current - The running app's version.
 * @returns Whether candidate is a higher X.Y.Z than current. False when either
 *   is not X.Y.Z.
 */
export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseReleaseVersion(candidate);
  const running = parseReleaseVersion(current);
  if (!next || !running) return false;
  const differing = next.findIndex((part, i) => part !== running[i]);
  return differing !== -1 && next[differing] > running[differing];
}

/**
 * The only pages the notice may open: this repository's releases on
 * github.com over https, written exactly as the URL parser would write it
 * (no credentials, port, query, fragment or dot segments).
 * @param url - The URL to open.
 * @returns Whether shell.openExternal may open it.
 */
export function isAllowedReleasePageUrl(url: string): boolean {
  const parsed = URL.parse(url);
  return (
    parsed !== null &&
    parsed.href === url &&
    parsed.protocol === "https:" &&
    parsed.host === ALLOWED_PAGE_HOST &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.search === "" &&
    parsed.hash === "" &&
    parsed.pathname.startsWith(RELEASES_PAGE_PATH_PREFIX)
  );
}

/**
 * @param version - A parsed release version.
 * @returns Its release page, built from the numbers only.
 */
function releasePageUrl([major, minor, patch]: Version): string {
  return `${RELEASES_PAGE_PREFIX}tag/v${major}.${minor}.${patch}`;
}

/**
 * @param updateInfo - The text of the latest release's latest-mac.yml.
 * @returns The value of its one top-level version line, unchecked.
 * @throws When it has no such line, or more than one.
 */
function readUpdateInfoVersion(updateInfo: string): string {
  const lines = [...updateInfo.matchAll(VERSION_LINE_RE)];
  if (lines.length !== 1) {
    throw new Error(
      `GitHub latest release: latest-mac.yml has ${lines.length} version lines`,
    );
  }
  return lines[0][1];
}

/**
 * Reads the latest release's version from its latest-mac.yml on github.com.
 * Reads nothing from and writes nothing to disk.
 * @param currentVersion - The running app's version (app.getVersion()).
 * @param fetchRelease - fetch, replaceable in tests.
 * @returns The latest release when it is newer than currentVersion, else null.
 * @throws When the request fails, times out, or the file does not hold one
 *   X.Y.Z version.
 */
export async function fetchNewerMacRelease(
  currentVersion: string,
  fetchRelease: typeof fetch = fetch,
): Promise<MacRelease | null> {
  const response = await fetchRelease(LATEST_MAC_UPDATE_INFO, {
    headers: { "User-Agent": "CointMU-Desktop" },
    signal: AbortSignal.timeout(RELEASE_CHECK_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`GitHub latest release: HTTP ${response.status}`);
  }
  const latest = readUpdateInfoVersion(await response.text());
  const version = parseReleaseVersion(latest);
  if (!version) {
    throw new Error(`GitHub latest release: version ${latest} is not X.Y.Z`);
  }
  if (!isNewerVersion(latest, currentVersion)) return null;
  return { version: version.join("."), pageUrl: releasePageUrl(version) };
}
