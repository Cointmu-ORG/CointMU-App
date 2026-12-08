/**
 * Titles and bodies of the issues the weekly pin check opens (doc 2.2).
 * The check opens no PR: PRs opened with GITHUB_TOKEN start no CI, so a
 * maintainer opens the bump PR from the values in the issue. The titles are
 * also how publish.sh finds an open issue to update instead of opening a
 * duplicate.
 */

const DOC_URL = "docs/node-architecture-2.0.md";

/**
 * The bump issue's title, and the title of the PR it asks for.
 * @param {"geth" | "nimbus"} client
 * @param {string} version
 */
function bumpTitle(client, version) {
  return `chore(node): bump ${client} to ${version}`;
}

/** @param {string | null} urgency */
function urgencySection(urgency) {
  return urgency
    ? `The release notes rate it:\n\n> ${urgency}`
    : "The release notes have no urgency line.";
}

/**
 * @param {Record<string, string> | null} gethEnv
 * @returns {string[]} The geth.env section, empty for Nimbus.
 */
function gethEnvSection(gethEnv) {
  if (!gethEnv) return [];
  const lines = Object.entries(gethEnv).map(
    ([key, value]) => `${key}=${value}`,
  );
  return [
    "In `scripts/mac-geth/geth.env`, set:",
    "```sh\n" + lines.join("\n") + "\n```",
  ];
}

/** @returns {string[]} The steps of the maintainer who opens the PR. */
function prSteps({ client, version, pinnedVersion, baseBranch }) {
  const steps = [
    `Open a PR into \`${baseBranch}\` titled \`${bumpTitle(client, version)}\` with the values above.`,
    `\`forks\` is copied from ${pinnedVersion}. Check it against the release notes: it must list every fork ${version} can run (N15).`,
    `Update the hard-coded values in \`src/main/nodeBinaries/pins.test.ts\` and the table in ${DOC_URL} section 2.1.`,
  ];
  if (client !== "geth") return steps;
  return [
    ...steps,
    "Check the Go and Xcode pins in `scripts/mac-geth/` against the geth release.",
    `The new entry has no macOS pin. With the maintainers' OK, run \`release.yml\` (\`workflow_dispatch\`, dry run) on the PR branch, then copy the JSON from the mac-geth-check step summary into \`geth.platforms.darwin-arm64\`. Until then \`pins.test.ts\` and a real release fail.`,
  ];
}

/**
 * @param {{ client: "geth" | "nimbus", version: string, pinnedVersion: string,
 *   notesUrl: string, urgency: string | null, checks: string[],
 *   clientPins: object, gethEnv: Record<string, string> | null,
 *   baseBranch: string, runUrl: string }} input
 * @returns {string} Markdown for the bump issue.
 */
function bumpIssueBody(input) {
  const { client, version, pinnedVersion, notesUrl, urgency, checks } = input;
  return [
    `${client} ${version} is out (pinned: ${pinnedVersion}): [release notes](${notesUrl}).`,
    urgencySection(urgency),
    "## Checks passed",
    checks.map((check) => `- ${check}`).join("\n"),
    "## New values",
    `Replace \`${client}\` in \`resources/node-binaries/pins.json\` with:`,
    "```json\n" + JSON.stringify(input.clientPins, null, 2) + "\n```",
    ...gethEnvSection(input.gethEnv),
    "## Open the PR",
    prSteps(input)
      .map((step) => `- [ ] ${step}`)
      .join("\n"),
    `Opened by the weekly \`node-pins.yml\` workflow (run: ${input.runUrl}). It opens no PR, because CI does not run on PRs opened with \`GITHUB_TOKEN\`.`,
  ].join("\n\n");
}

/**
 * @param {{ client: string, version: string, error: string, runUrl: string }} input
 * @returns {{ title: string, body: string }}
 */
function failureIssue({ client, version, error, runUrl }) {
  return {
    title: `node-pins: ${client} ${version} check failed`,
    body: [
      `The weekly pin check could not verify ${client} ${version}, so it opened no bump issue.`,
      "```text\n" + error + "\n```",
      `Run: ${runUrl}`,
      "If a release is signed by a key the check does not know, vet that key first. Then add it to `scripts/node-pins/keys/` and `SIGNERS` in `scripts/node-pins/signatures.js`.",
    ].join("\n\n"),
  };
}

module.exports = { bumpIssueBody, bumpTitle, failureIssue };
