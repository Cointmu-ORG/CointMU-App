/**
 * The new pins.json entry and, for geth, the scripts/mac-geth/geth.env
 * values of a bump.
 *
 * A geth bump has no darwin-arm64 pin: the release job builds macOS geth
 * (N2), and the maintainers add its pin to the bump PR (doc 2.2).
 */

const SHORT_COMMIT_LENGTH = 8;

/**
 * @param {object} pins - The parsed pins.json.
 * @param {"geth" | "nimbus"} client
 * @param {string} version
 * @param {Record<string, object>} platformPins - The new pins per platform.
 * @returns {object} A new pins object; `forks` and the other client are kept.
 */
function bumpPins(pins, client, version, platformPins) {
  return {
    ...pins,
    [client]: { ...pins[client], version, platforms: { ...platformPins } },
  };
}

/**
 * @param {string} version - The new geth version.
 * @param {string} commit - The full commit its tag points at.
 * @returns {Record<string, string>} The geth.env lines that change for it.
 */
function gethEnvValues(version, commit) {
  return {
    GETH_TAG: `v${version}`,
    GETH_VERSION: version,
    GETH_COMMIT: commit,
    GETH_ARCHIVE_DIR: `geth-darwin-arm64-${version}-${commit.slice(0, SHORT_COMMIT_LENGTH)}`,
    GETH_RELEASE_TAG: `geth-darwin-${version}`,
  };
}

module.exports = { bumpPins, gethEnvValues };
