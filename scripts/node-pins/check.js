/**
 * The weekly pin check (doc 2.2, N19): compares the latest stable release of
 * one client with pins.json and, for a newer one, verifies it and writes
 * the bump. publish.sh turns the result folder into a PR or an issue.
 *
 * Usage: node scripts/node-pins/check.js <geth|nimbus> <outDir>
 *
 * Result folder: result.json `{ status: "current" | "bump" | "failed",
 * client, version, pinnedVersion, message? }`; for a bump pins.json,
 * branch.txt, pr-title.txt, pr-body.md, refused-issue-title.txt,
 * refused-issue-body.md and, for geth, geth.env, mac-issue-title.txt,
 * mac-issue-body.md; for a failure issue-title.txt and issue-body.md.
 *
 * Env: NODE_PINS_PATH and GETH_ENV_PATH override the repo files (for a
 * local run); GITHUB_TOKEN is optional.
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
const {
  failureIssue,
  macGethIssue,
  prBody,
  prRefusedIssue,
  prTitle,
} = require("./messages.js");
const { bumpGethEnv, bumpPins } = require("./pinsUpdate.js");
const { urgencyLine } = require("./releaseNotes.js");
const { isNewer, parseVersion } = require("./versions.js");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const PINS_PATH =
  process.env.NODE_PINS_PATH ??
  path.join(REPO_ROOT, "resources/node-binaries/pins.json");
const GETH_ENV_PATH =
  process.env.GETH_ENV_PATH ??
  path.join(REPO_ROOT, "scripts/mac-geth/geth.env");
const REPOS = Object.freeze({ geth: GETH_REPO, nimbus: NIMBUS_REPO });
// Fixed per client so a newer bump updates the open PR (publish.sh).
const BUMP_BRANCH_PREFIX = "node-pins/";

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

/** Writes the bump files for a verified release. */
function writeBump({ outDir, client, version, pins, release, verified }) {
  const pinnedVersion = pins[client].version;
  const bumped = bumpPins(pins, client, version, verified.platformPins);
  const branch = `${BUMP_BRANCH_PREFIX}${client}`;
  const refused = prRefusedIssue({ client, version, branch, runUrl: runUrl() });
  const files = {
    "pins.json": `${JSON.stringify(bumped, null, 2)}\n`,
    "branch.txt": branch,
    "refused-issue-title.txt": refused.title,
    "refused-issue-body.md": refused.body,
    "pr-title.txt": prTitle(client, version),
    "pr-body.md": prBody({
      client,
      version,
      pinnedVersion,
      notesUrl: release.html_url,
      urgency: urgencyLine(release.body ?? ""),
      checks: verified.checks,
    }),
  };
  if (client === "geth") {
    const issue = macGethIssue({
      version,
      commit: verified.commit,
      branch,
    });
    files["geth.env"] = bumpGethEnv(
      readFileSync(GETH_ENV_PATH, "utf8"),
      version,
      verified.commit,
    );
    files["mac-issue-title.txt"] = issue.title;
    files["mac-issue-body.md"] = issue.body;
  }
  writeOutputs(outDir, files);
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
