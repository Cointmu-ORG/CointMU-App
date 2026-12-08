/**
 * Verifies a new geth or Nimbus release the way doc 2.2 "Where PGP fits"
 * describes, and computes its pins.
 *
 * - geth: each archive's `.asc` against that platform's builder key.
 * - Nimbus: the signed release tag, then each `nimbus_beacon_node` against
 *   the SHA512 sums in the release notes.
 */
const { writeFileSync } = require("fs");
const path = require("path");
const { download, extractMember, hashFile } = require("./artifacts.js");
const { getJson } = require("./github.js");
const { parseNimbusSha512 } = require("./releaseNotes.js");
const { SIGNERS, verifyDetached } = require("./signatures.js");
const { gethSources, nimbusSources } = require("./sources.js");

const GETH_REPO = "ethereum/go-ethereum";
const NIMBUS_REPO = "status-im/nimbus-eth2";
const SIGNED_TAG_LINE = /^(object|tag) (\S+)$/;

/**
 * Downloads one platform's archive, runs its checks, and returns its pin.
 *
 * @param {import("./sources.js").Source} source
 * @param {string} workDir
 * @param {{ archive?: (file: string) => Promise<void>,
 *   binary?: (file: string) => Promise<void> }} checks
 */
async function pinPlatform(source, workDir, checks) {
  const archive = path.join(workDir, path.basename(source.url));
  const archiveBytes = await download(source.url, archive);
  await checks.archive?.(archive);
  const binary = extractMember(
    archive,
    source.binaryPath,
    path.join(workDir, source.platform),
  );
  await checks.binary?.(binary);
  return {
    url: source.url,
    archiveSha256: await hashFile(archive, "sha256"),
    archiveBytes,
    binaryPath: source.binaryPath,
    binarySha256: await hashFile(binary, "sha256"),
  };
}

/** @param {string} repo @param {string} version */
function tagRef(repo, version) {
  return getJson(`repos/${repo}/git/ref/tags/v${version}`);
}

/**
 * @param {string} version
 * @param {string} workDir
 * @returns {Promise<{ commit: string, platformPins: object, checks: string[] }>}
 */
async function checkGeth(version, workDir) {
  const ref = await tagRef(GETH_REPO, version);
  const commit =
    ref.object.type === "tag"
      ? (await getJson(`repos/${GETH_REPO}/git/tags/${ref.object.sha}`)).object
          .sha
      : ref.object.sha;
  const platformPins = {};
  for (const source of gethSources(version, commit)) {
    platformPins[source.platform] = await pinPlatform(source, workDir, {
      archive: async (file) => {
        const signature = `${file}.asc`;
        await download(source.signatureUrl, signature);
        verifyDetached({
          dataPath: file,
          signaturePath: signature,
          fingerprint: SIGNERS.geth[source.platform],
        });
      },
    });
  }
  return {
    commit,
    platformPins,
    checks: [
      `Tag v${version} points at \`${commit}\`; the archive names carry its first 8 characters.`,
      `The linux-x64 archive's \`.asc\` verifies against the pinned Go Ethereum Linux Builder key \`${SIGNERS.geth["linux-x64"]}\`.`,
      `The win32-x64 archive's \`.asc\` verifies against the pinned Go Ethereum Windows Builder key \`${SIGNERS.geth["win32-x64"]}\`.`,
    ],
  };
}

/**
 * Verifies the signed tag and returns the commit from its signed payload.
 *
 * @param {string} version
 * @param {string} workDir
 */
async function verifiedNimbusCommit(version, workDir) {
  const ref = await tagRef(NIMBUS_REPO, version);
  if (ref.object.type !== "tag") {
    throw new Error(`Nimbus v${version} is not an annotated, signed tag`);
  }
  const tag = await getJson(`repos/${NIMBUS_REPO}/git/tags/${ref.object.sha}`);
  const { payload, signature } = tag.verification ?? {};
  if (!payload || !signature) {
    throw new Error(`Nimbus tag v${version} has no signature`);
  }
  const payloadPath = path.join(workDir, "tag.payload");
  const signaturePath = path.join(workDir, "tag.sig");
  writeFileSync(payloadPath, payload);
  writeFileSync(signaturePath, signature);
  verifyDetached({
    dataPath: payloadPath,
    signaturePath,
    fingerprint: SIGNERS.nimbus.tag,
  });
  const fields = Object.fromEntries(
    payload
      .split("\n")
      .map((line) => SIGNED_TAG_LINE.exec(line))
      .filter(Boolean)
      .map((match) => [match[1], match[2]]),
  );
  if (fields.tag !== `v${version}` || !fields.object) {
    throw new Error(`The signed tag names ${fields.tag}, not v${version}`);
  }
  return fields.object;
}

/**
 * @param {string} version
 * @param {{ body: string, assets: { name: string }[] }} release
 * @param {string} workDir
 * @returns {Promise<{ commit: string, platformPins: object, checks: string[] }>}
 */
async function checkNimbus(version, release, workDir) {
  const commit = await verifiedNimbusCommit(version, workDir);
  const sums = parseNimbusSha512(release.body);
  const assetNames = release.assets.map((asset) => asset.name);
  const platformPins = {};
  for (const source of nimbusSources(version, commit, assetNames)) {
    platformPins[source.platform] = await pinPlatform(source, workDir, {
      binary: async (file) => {
        const sha512 = await hashFile(file, "sha512");
        if (sha512 !== sums[source.platform]) {
          throw new Error(
            `${source.binaryPath} SHA512 ${sha512} does not match the release notes`,
          );
        }
      },
    });
  }
  return {
    commit,
    platformPins,
    checks: [
      `Tag v${version} is signed by the pinned key \`${SIGNERS.nimbus.tag}\` and points at \`${commit}\`; the archive names carry its first 8 characters.`,
      `\`nimbus_beacon_node\` of linux-x64, win32-x64 and darwin-arm64 matches the SHA512 sums in the release notes.`,
    ],
  };
}

module.exports = { GETH_REPO, NIMBUS_REPO, checkGeth, checkNimbus };
