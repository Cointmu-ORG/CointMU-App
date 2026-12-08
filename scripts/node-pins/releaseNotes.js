/**
 * Reads the parts of a release's notes the pin check needs: Nimbus's SHA512
 * sums (it signs its tag, not its binaries; O2) and the urgency line that
 * the bump issue copies (doc 2.2).
 */

// Headings of the Nimbus "SHA512 checksums" block, per pins.json platform.
const NIMBUS_SUM_HEADINGS = Object.freeze({
  "linux-x64": "# Linux AMD64",
  "win32-x64": "# Windows AMD64",
  "darwin-arm64": "# macOS ARM64",
});
const BEACON_NODE_SUM = /^([0-9a-f]{128}) {2}nimbus_beacon_node(\.exe)?$/;
const URGENCY_GUIDELINES_HEADING = "## Urgency guidelines";
const URGENCY_MARK = /`(low|medium|high)-urgency`/;

/** @param {string} body */
function linesOf(body) {
  return body.split(/\r?\n/).map((line) => line.trim());
}

/**
 * @param {string} body - The Nimbus release notes.
 * @returns {Record<"linux-x64" | "win32-x64" | "darwin-arm64", string>}
 *   The `nimbus_beacon_node` SHA512 of each platform.
 * @throws {Error} Naming the platform whose sum is missing.
 */
function parseNimbusSha512(body) {
  const lines = linesOf(body);
  const sums = {};
  for (const [platform, heading] of Object.entries(NIMBUS_SUM_HEADINGS)) {
    const start = lines.indexOf(heading);
    const section = start === -1 ? [] : lines.slice(start + 1);
    const end = section.findIndex((line) => line.startsWith("#"));
    const match = section
      .slice(0, end === -1 ? section.length : end)
      .map((line) => BEACON_NODE_SUM.exec(line))
      .find(Boolean);
    if (!match) {
      throw new Error(`The release notes have no SHA512 for ${platform}`);
    }
    sums[platform] = match[1];
  }
  return sums;
}

/**
 * @param {string} body - Release notes.
 * @returns {string | null} The first line rating the release's urgency, or
 *   null when the notes rate none.
 */
function urgencyLine(body) {
  const [notes] = body.split(URGENCY_GUIDELINES_HEADING);
  return linesOf(notes).find((line) => URGENCY_MARK.test(line)) ?? null;
}

module.exports = { parseNimbusSha512, urgencyLine };
