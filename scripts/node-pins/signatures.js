/**
 * PGP checks for the weekly pin check (doc 2.2 "Where PGP fits", O2).
 *
 * Only the keys in ./keys are trusted, and each check names the one key
 * that must have signed: geth archives per platform builder, the Nimbus
 * release tag by its signer. A release signed by any other key fails, and
 * the maintainers vet the new key before adding it here.
 */
const { execFileSync } = require("child_process");
const { mkdtempSync, rmSync } = require("fs");
const { tmpdir } = require("os");
const path = require("path");

const KEYS_DIR = path.join(__dirname, "keys");

const SIGNERS = Object.freeze({
  geth: Object.freeze({
    // "Go Ethereum Linux Builder", key ID listed on geth.ethereum.org/downloads
    "linux-x64": "FDE5A1A044FA13D2F7ADA019A61A13569BA28146",
    // "Go Ethereum Windows Builder"
    "win32-x64": "C4B32BB1F6034241A9E650A19417309ED2A67EAC",
  }),
  nimbus: Object.freeze({
    // tersec, who signed v26.11.2 (key from github.com/tersec.gpg)
    tag: "1E72A466C7FB1B467522FEB63D7A11A0156519DC",
  }),
});

const KEY_FILES = Object.freeze({
  [SIGNERS.geth["linux-x64"]]: "geth-linux-builder.asc",
  [SIGNERS.geth["win32-x64"]]: "geth-windows-builder.asc",
  [SIGNERS.nimbus.tag]: "nimbus-tersec.asc",
});

const STATUS_PREFIX = "[GNUPG:] ";
const REFUSED_STATUSES = [
  "BADSIG",
  "ERRSIG",
  "EXPSIG",
  "EXPKEYSIG",
  "REVKEYSIG",
];
// VALIDSIG <fpr> <date> <ts> <expire> <ver> <reserved> <pk-algo> <hash-algo> <class> <primary-fpr>
const VALIDSIG_PRIMARY_FIELD = 10;

/**
 * @param {string} statusText - gpg `--status-fd` output.
 * @returns {string | null} The signing key's primary fingerprint, or null
 *   when the signature is bad, from an expired or revoked key, or missing.
 */
function parseValidSigner(statusText) {
  const statuses = statusText
    .split("\n")
    .filter((line) => line.startsWith(STATUS_PREFIX))
    .map((line) => line.slice(STATUS_PREFIX.length).split(" "));
  if (statuses.some(([keyword]) => REFUSED_STATUSES.includes(keyword)))
    return null;
  const valid = statuses.find(([keyword]) => keyword === "VALIDSIG");
  return valid?.[VALIDSIG_PRIMARY_FIELD] ?? null;
}

/**
 * Checks a detached signature against one pinned key, in a throwaway
 * keyring that holds only that key.
 *
 * @param {{ dataPath: string, signaturePath: string, fingerprint: string }} input
 * @throws {Error} When the key is not pinned or the file is not signed by it.
 */
function verifyDetached({ dataPath, signaturePath, fingerprint }) {
  const keyFile = KEY_FILES[fingerprint];
  if (!keyFile) throw new Error(`No pinned key file for ${fingerprint}`);
  const home = mkdtempSync(path.join(tmpdir(), "node-pins-gpg-"));
  try {
    const gpg = (args) =>
      execFileSync("gpg", ["--homedir", home, "--batch", "--no-tty", ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    gpg(["--quiet", "--import", path.join(KEYS_DIR, keyFile)]);
    let status = "";
    try {
      status = gpg(["--status-fd", "1", "--verify", signaturePath, dataPath]);
    } catch (error) {
      // gpg exits non-zero on a bad signature; its status lines say why.
      status = String(error.stdout ?? "");
    }
    const signer = parseValidSigner(status);
    if (signer !== fingerprint) {
      throw new Error(
        `${path.basename(dataPath)} is not signed by ${fingerprint} (signed by ${signer ?? "no valid key"})`,
      );
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

module.exports = { SIGNERS, parseValidSigner, verifyDetached };
