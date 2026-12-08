/**
 * Writes a bump into pins.json and, for geth, into scripts/mac-geth/geth.env.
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
 * @param {string} text - geth.env.
 * @param {string} version - The new geth version.
 * @param {string} commit - The full commit its tag points at.
 * @returns {string} geth.env for the new version, comments kept.
 * @throws {Error} When geth.env lacks one of the keys.
 */
function bumpGethEnv(text, version, commit) {
  const values = {
    GETH_TAG: `v${version}`,
    GETH_VERSION: version,
    GETH_COMMIT: commit,
    GETH_ARCHIVE_DIR: `geth-darwin-arm64-${version}-${commit.slice(0, SHORT_COMMIT_LENGTH)}`,
    GETH_RELEASE_TAG: `geth-darwin-${version}`,
  };
  return Object.entries(values).reduce((env, [key, value]) => {
    const line = new RegExp(`^${key}=.*$`, "m");
    if (!line.test(env)) throw new Error(`geth.env has no ${key}`);
    return env.replace(line, `${key}=${value}`);
  }, text);
}

module.exports = { bumpGethEnv, bumpPins };
