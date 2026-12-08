/** Release versions of geth and Nimbus: exact `X.Y.Z`, never a pre-release. */

const VERSION_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)$/;

/**
 * @param {string} tag - A release tag such as `v1.17.12`, or a bare version.
 * @returns {[number, number, number]}
 * @throws {Error} For anything that is not a plain `X.Y.Z` release.
 */
function parseVersion(tag) {
  const match = VERSION_PATTERN.exec(tag);
  if (!match) throw new Error(`Not a release version: ${tag}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * @param {string} candidate - The latest release's tag or version.
 * @param {string} pinned - The version in pins.json.
 * @returns {boolean} True when the candidate is higher than the pin.
 */
function isNewer(candidate, pinned) {
  const next = parseVersion(candidate);
  const current = parseVersion(pinned);
  const differing = next.findIndex((part, index) => part !== current[index]);
  return differing !== -1 && next[differing] > current[differing];
}

module.exports = { isNewer, parseVersion };
