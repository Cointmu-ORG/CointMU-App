import { describe, expect, it } from "vitest";
import { bumpIssueBody, bumpTitle, failureIssue } from "./messages.js";

const NIMBUS_URGENCY =
  "The Nimbus consensus client `v26.12` release is `medium-urgency` for all networks.";
const RUN_URL = "https://github.com/owner/repo/actions/runs/1";
const GETH_COMMIT = "abcdef1234567890abcdef1234567890abcdef12";
const CLIENT_PINS = {
  version: "26.12.0",
  forks: ["FULU"],
  platforms: { "linux-x64": { archiveSha256: "a".repeat(64) } },
};

function body(overrides) {
  return bumpIssueBody({
    client: "nimbus",
    version: "26.12.0",
    pinnedVersion: "26.11.2",
    notesUrl: "https://github.com/status-im/nimbus-eth2/releases/tag/v26.12.0",
    urgency: NIMBUS_URGENCY,
    checks: ["Signed tag v26.12.0 verified"],
    clientPins: CLIENT_PINS,
    gethEnv: null,
    baseBranch: "MainPoS",
    runUrl: RUN_URL,
    ...overrides,
  });
}

describe("bumpTitle", () => {
  it("uses the title from doc 2.2", () => {
    expect(bumpTitle("geth", "1.17.12")).toBe(
      "chore(node): bump geth to 1.17.12",
    );
  });
});

describe("bumpIssueBody", () => {
  it("links the notes, quotes the urgency line and lists the checks", () => {
    const text = body();
    expect(text).toContain(
      "https://github.com/status-im/nimbus-eth2/releases/tag/v26.12.0",
    );
    expect(text).toContain(`> ${NIMBUS_URGENCY}`);
    expect(text).toContain("- Signed tag v26.12.0 verified");
    expect(text).toContain("26.11.2");
    expect(text).toContain(RUN_URL);
  });

  it("gives the new pins.json entry to paste", () => {
    expect(body()).toContain(
      "```json\n" + JSON.stringify(CLIENT_PINS, null, 2) + "\n```",
    );
  });

  it("asks a maintainer to open the PR into the base branch", () => {
    const text = body();
    expect(text).toContain("into `MainPoS`");
    expect(text).toContain("`chore(node): bump nimbus to 26.12.0`");
    expect(text).not.toContain("release.yml");
  });

  it("says when the notes rate no urgency", () => {
    expect(body({ urgency: null })).toContain(
      "The release notes have no urgency line.",
    );
  });

  it("gives the geth.env lines and the macOS steps in a geth bump", () => {
    const text = body({
      client: "geth",
      version: "1.17.12",
      gethEnv: { GETH_TAG: "v1.17.12", GETH_COMMIT: GETH_COMMIT },
    });
    expect(text).toContain(
      `\`\`\`sh\nGETH_TAG=v1.17.12\nGETH_COMMIT=${GETH_COMMIT}\n\`\`\``,
    );
    expect(text).toContain("release.yml");
    expect(text).toContain("geth.platforms.darwin-arm64");
  });
});

describe("failureIssue", () => {
  it("names the client, version, error and run", () => {
    const issue = failureIssue({
      client: "nimbus",
      version: "26.12.0",
      error: "tag.payload is not signed by 1E72",
      runUrl: RUN_URL,
    });
    expect(issue.title).toBe("node-pins: nimbus 26.12.0 check failed");
    expect(issue.body).toContain("tag.payload is not signed by 1E72");
    expect(issue.body).toContain(RUN_URL);
    expect(issue.body).toContain("scripts/node-pins/keys/");
  });
});
