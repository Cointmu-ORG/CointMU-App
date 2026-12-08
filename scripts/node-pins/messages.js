/**
 * Titles and bodies of the pull requests and issues the weekly pin check
 * opens (doc 2.2). The titles are also how publish.sh finds an open one to
 * update instead of opening a duplicate.
 */

const DOC_URL = "docs/node-architecture-2.0.md";

/**
 * @param {"geth" | "nimbus"} client
 * @param {string} version
 */
function prTitle(client, version) {
  return `chore(node): bump ${client} to ${version}`;
}

/** @param {string} version */
function macGethIssueTitle(version) {
  return `node-pins: build macOS geth ${version}`;
}

/** @param {string | null} urgency */
function urgencySection(urgency) {
  return urgency
    ? `The release notes rate it:\n\n> ${urgency}`
    : "The release notes have no urgency line.";
}

/**
 * @param {{ client: "geth" | "nimbus", version: string, pinnedVersion: string,
 *   notesUrl: string, urgency: string | null, checks: string[] }} input
 * @returns {string} Markdown for the bump PR.
 */
function prBody({ client, version, pinnedVersion, notesUrl, urgency, checks }) {
  const isGeth = client === "geth";
  const reviewItems = [
    `\`forks\` in pins.json is copied from ${pinnedVersion}. Check it against the release notes: it must list every fork ${version} can run (N15).`,
    `Update the hard-coded values in \`src/main/nodeBinaries/pins.test.ts\` and the table in ${DOC_URL} section 2.1.`,
    ...(isGeth
      ? [
          `Pin \`geth.platforms.darwin-arm64\` before merging: see the issue "${macGethIssueTitle(version)}". This PR removes the ${pinnedVersion} macOS entry, so \`pins.test.ts\` and a real release fail until it is back.`,
        ]
      : []),
  ];
  return [
    `Bumps ${client} from ${pinnedVersion} to ${version}: [release notes](${notesUrl}).`,
    urgencySection(urgency),
    "## Checks passed",
    checks.map((check) => `- ${check}`).join("\n"),
    "## Before merging",
    reviewItems.map((item) => `- [ ] ${item}`).join("\n"),
    "## CI",
    "CI does not run on this PR until a maintainer pushes to the branch or re-runs the workflows (PRs opened with `GITHUB_TOKEN` start no workflows).",
    "Opened by the weekly `node-pins.yml` workflow. It never merges anything.",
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
      `The weekly pin check could not verify ${client} ${version}, so it opened no bump PR.`,
      "```text\n" + error + "\n```",
      `Run: ${runUrl}`,
      "If a release is signed by a key the check does not know, vet that key first. Then add it to `scripts/node-pins/keys/` and `SIGNERS` in `scripts/node-pins/signatures.js`.",
    ].join("\n\n"),
  };
}

/**
 * @param {{ version: string, commit: string, branch: string }} input
 * @returns {{ title: string, body: string }}
 */
function macGethIssue({ version, commit, branch }) {
  return {
    title: macGethIssueTitle(version),
    body: [
      `geth ${version} (commit \`${commit}\`) has no official macOS build. The bump PR on \`${branch}\` updates \`scripts/mac-geth/geth.env\` and removes the darwin-arm64 pin.`,
      [
        "1. Check the Go and Xcode pins in `scripts/mac-geth/` against the geth release.",
        `2. With the maintainers' OK, run \`release.yml\` (\`workflow_dispatch\`, dry run) on \`${branch}\`.`,
        "3. Copy the JSON from the mac-geth-check step summary into `geth.platforms.darwin-arm64` of `resources/node-binaries/pins.json` on the same branch.",
      ].join("\n"),
    ].join("\n\n"),
  };
}

/**
 * @param {{ client: string, version: string, branch: string, runUrl: string }} input
 * @returns {{ title: string, body: string }}
 */
function prRefusedIssue({ client, version, branch, runUrl }) {
  return {
    title: `node-pins: open the ${client} ${version} bump PR`,
    body: [
      `The checks passed and the bump is on \`${branch}\`, but GitHub refused to open the PR.`,
      'Turn on "Allow GitHub Actions to create and approve pull requests" in the repository\'s Actions settings, or open the PR from that branch by hand.',
      `Run: ${runUrl}`,
    ].join("\n\n"),
  };
}

module.exports = {
  failureIssue,
  macGethIssue,
  prBody,
  prRefusedIssue,
  prTitle,
};
