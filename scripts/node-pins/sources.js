/**
 * Where each pinned platform's official archive lives (doc 2.1). macOS geth
 * has no official build; the release job builds it (N2), so it is not here.
 *
 * @typedef {"linux-x64" | "win32-x64" | "darwin-arm64"} PlatformKey
 * @typedef {{ platform: PlatformKey, url: string, signatureUrl?: string,
 *   binaryPath: string }} Source
 */

const GETH_STORE = "https://gethstore.blob.core.windows.net/builds";
const NIMBUS_RELEASES =
  "https://github.com/status-im/nimbus-eth2/releases/download";
// The official archive names carry the first 8 characters of the commit.
const SHORT_COMMIT_LENGTH = 8;

const GETH_PLATFORMS = Object.freeze([
  { platform: "linux-x64", os: "linux", extension: ".tar.gz", binary: "geth" },
  {
    platform: "win32-x64",
    os: "windows",
    extension: ".zip",
    binary: "geth.exe",
  },
]);
const NIMBUS_PLATFORMS = Object.freeze([
  {
    platform: "linux-x64",
    target: "Linux_amd64",
    binary: "nimbus_beacon_node",
  },
  {
    platform: "win32-x64",
    target: "Windows_amd64",
    binary: "nimbus_beacon_node.exe",
  },
  {
    platform: "darwin-arm64",
    target: "macOS_arm64",
    binary: "nimbus_beacon_node",
  },
]);

/** @param {string} commit */
function shortCommit(commit) {
  return commit.slice(0, SHORT_COMMIT_LENGTH);
}

/**
 * @param {string} version - e.g. `1.17.12`.
 * @param {string} commit - The commit the release tag points at.
 * @returns {Source[]} The geth build-store archives and their `.asc` files.
 */
function gethSources(version, commit) {
  return GETH_PLATFORMS.map(({ platform, os, extension, binary }) => {
    const dir = `geth-${os}-amd64-${version}-${shortCommit(commit)}`;
    const url = `${GETH_STORE}/${dir}${extension}`;
    return {
      platform,
      url,
      signatureUrl: `${url}.asc`,
      binaryPath: `${dir}/${binary}`,
    };
  });
}

/**
 * @param {string} version - e.g. `26.12.0`.
 * @param {string} commit - The commit the signed tag points at.
 * @param {string[]} assetNames - The release's asset names.
 * @returns {Source[]} The Nimbus release archives.
 * @throws {Error} Naming an archive the release lacks.
 */
function nimbusSources(version, commit, assetNames) {
  return NIMBUS_PLATFORMS.map(({ platform, target, binary }) => {
    const dir = `nimbus-eth2_${target}_${version}_${shortCommit(commit)}`;
    const name = `${dir}.tar.gz`;
    if (!assetNames.includes(name)) {
      throw new Error(`The Nimbus ${version} release has no ${name}`);
    }
    return {
      platform,
      url: `${NIMBUS_RELEASES}/v${version}/${name}`,
      binaryPath: `${dir}/build/${binary}`,
    };
  });
}

module.exports = { gethSources, nimbusSources };
