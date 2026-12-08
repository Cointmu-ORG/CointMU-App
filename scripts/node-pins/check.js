/**
 * The weekly pin check (doc 2.2, N19): compares the latest stable release of
 * one client with pins.json and, for a newer one, verifies it and writes
 * the bump values. publish.sh turns the result folder into an issue.
 *
 * Usage: node scripts/node-pins/check.js <geth|nimbus> <outDir>
 *
 * Result folder: result.json `{ status: "current" | "bump" | "failed",
 * client, version, pinnedVersion, message? }`; for a bump or a failure
 * also issue-title.txt and issue-body.md.
 *
 * Env: NODE_PINS_PATH overrides the repo's pins.json (for a local run);
 * PINS_BRANCH names the branch the bump PR goes into; GITHUB_TOKEN is
 * optional.
 */
const {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("fs");
const { tmpdir } = require("os");
const path = require("path");
const {
  GETH_REPO,
  NIMBUS_REPO,
  checkGeth,
  checkNimbus,
} = require("./clients.js");
const { getJson } = require("./github.js");
const { bumpIssueBody, bumpTitle, failureIssue } = require("./messages.js");
const { bumpPins, gethEnvValues } = require("./pinsUpdate.js");
const { urgencyLine } = require("./releaseNotes.js");
const { isNewer, parseVersion } = require("./versions.js");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const PINS_PATH =
  process.env.NODE_PINS_PATH ??
  path.join(REPO_ROOT, "resources/node-binaries/pins.json");
// The 2.0 pins live on MainPoS until 2.0 reaches main.
const PINS_BRANCH = process.env.PINS_BRANCH ?? "MainPoS";
const REPOS = Object.freeze({ geth: GETH_REPO, nimbus: NIMBUS_REPO });

function runUrl() {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
  return GITHUB_RUN_ID
    ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
    : "(local run)";
}

/** @param {string} outDir @param {Record<string, string>} files */
function writeOutputs(outDir, files) {
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(path.join(outDir, name), text);
  }
}

/** Writes the bump issue for a verified release. */
function writeBump({ outDir, client, version, pins, release, verified }) {
  const bumped = bumpPins(pins, client, version, verified.platformPins);
  writeOutputs(outDir, {
    "issue-title.txt": bumpTitle(client, version),
    "issue-body.md": bumpIssueBody({
      client,
      version,
      pinnedVersion: pins[client].version,
      notesUrl: release.html_url,
      urgency: urgencyLine(release.body ?? ""),
      checks: verified.checks,
      clientPins: bumped[client],
      gethEnv:
        client === "geth" ? gethEnvValues(version, verified.commit) : null,
      baseBranch: PINS_BRANCH,
      runUrl: runUrl(),
    }),
  });
}

/**
 * @param {"geth" | "nimbus"} client
 * @param {string} outDir
 * @returns {Promise<object>} The result written to result.json.
 */
async function check(client, outDir) {
  const pins = JSON.parse(readFileSync(PINS_PATH, "utf8"));
  const pinnedVersion = pins[client].version;
  const release = await getJson(`repos/${REPOS[client]}/releases/latest`);
  const version = parseVersion(release.tag_name).join(".");
  const result = { client, version, pinnedVersion };
  if (!isNewer(version, pinnedVersion)) return { ...result, status: "current" };

  const workDir = mkdtempSync(path.join(tmpdir(), `node-pins-${client}-`));
  try {
    const verified =
      client === "geth"
        ? await checkGeth(version, workDir)
        : await checkNimbus(version, release, workDir);
    writeBump({ outDir, client, version, pins, release, verified });
    return { ...result, status: "bump" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const issue = failureIssue({
      client,
      version,
      error: message,
      runUrl: runUrl(),
    });
    writeOutputs(outDir, {
      "issue-title.txt": issue.title,
      "issue-body.md": issue.body,
    });
    return { ...result, status: "failed", message };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

async function main() {
  const [client, outDir] = process.argv.slice(2);
  if (!(client in REPOS) || !outDir) {
    throw new Error("usage: check.js <geth|nimbus> <outDir>");
  }
  mkdirSync(outDir, { recursive: true });
  const result = await check(client, outDir);
  writeOutputs(outDir, {
    "result.json": `${JSON.stringify(result, null, 2)}\n`,
  });
  console.log(
    `${client}: ${result.status} (pinned ${result.pinnedVersion}, latest ${result.version})`,
  );
  if (result.message) console.log(result.message);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
