/** Downloads, hashes and unpacks release archives for the pin check. */
const { execFileSync } = require("child_process");
const { createHash } = require("crypto");
const {
  createReadStream,
  createWriteStream,
  mkdirSync,
  statSync,
} = require("fs");
const path = require("path");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");

const DOWNLOAD_TIMEOUT_MS = 600_000;

/**
 * Downloads a file in full. A body shorter or longer than its
 * content-length fails, so partial bytes are never hashed into a pin.
 *
 * @param {string} url - An https URL.
 * @param {string} file - Where to write it.
 * @returns {Promise<number>} The size in bytes.
 * @throws {Error} On a failed status, a missing length, a size mismatch or the timeout.
 */
async function download(url, file) {
  if (!url.startsWith("https://")) throw new Error(`Not an https URL: ${url}`);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.url.startsWith("https://")) {
    throw new Error(`Download of ${url} was redirected off https`);
  }
  if (!response.ok || !response.body) {
    throw new Error(`Download of ${url} failed: HTTP ${response.status}`);
  }
  const expected = Number(response.headers.get("content-length"));
  if (!Number.isInteger(expected) || expected <= 0) {
    throw new Error(`Download of ${url} has no content-length`);
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
  const bytes = statSync(file).size;
  if (bytes !== expected) {
    throw new Error(
      `Download of ${url} ended at ${bytes} of ${expected} bytes`,
    );
  }
  return bytes;
}

/**
 * @param {string} file
 * @param {"sha256" | "sha512"} algorithm
 * @returns {Promise<string>} The lowercase hex digest.
 */
async function hashFile(file, algorithm) {
  const hash = createHash(algorithm);
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

/**
 * Unpacks one member of a .tar.gz or .zip archive.
 *
 * @param {string} archive
 * @param {string} member - Its `/`-separated path inside the archive.
 * @param {string} dir - An empty folder to unpack into.
 * @returns {string} The unpacked file's path.
 */
function extractMember(archive, member, dir) {
  mkdirSync(dir, { recursive: true });
  const args = archive.endsWith(".zip")
    ? ["unzip", ["-q", "-o", archive, member, "-d", dir]]
    : ["tar", ["-xzf", archive, "-C", dir, member]];
  execFileSync(args[0], args[1], { stdio: ["ignore", "ignore", "inherit"] });
  return path.join(dir, ...member.split("/"));
}

module.exports = { download, extractMember, hashFile };
