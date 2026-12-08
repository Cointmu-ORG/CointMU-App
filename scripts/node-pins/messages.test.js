import { describe, expect, it } from "vitest";
import {
  failureIssue,
  macGethIssue,
  prBody,
  prRefusedIssue,
  prTitle,
} from "./messages.js";

const NIMBUS_URGENCY =
  "The Nimbus consensus client `v26.12` release is `medium-urgency` for all networks.";
const RUN_URL = "https://github.com/owner/repo/actions/runs/1";

function body(overrides) {
  return prBody({
    client: "nimbus",
    version: "26.12.0",
    pinnedVersion: "26.11.2",
    notesUrl: "https://github.com/status-im/nimbus-eth2/releases/tag/v26.12.0",
    urgency: NIMBUS_URGENCY,
    checks: ["Signed tag v26.12.0 verified"],
    ...overrides,
  });
}

describe("prTitle", () => {
  it("uses the title from doc 2.2", () => {
    expect(prTitle("geth", "1.17.12")).toBe(
      "chore(node): bump geth to 1.17.12",
    );
  });
});

describe("prBody", () => {
  it("links the notes, quotes the urgency line and lists the checks", () => {
    const text = body();
    expect(text).toContain(
      "https://github.com/status-im/nimbus-eth2/releases/tag/v26.12.0",
    );
    expect(text).toContain(`> ${NIMBUS_URGENCY}`);
    expect(text).toContain("- Signed tag v26.12.0 verified");
    expect(text).toContain("26.11.2");
    expect(text).not.toContain("darwin-arm64");
  });

  it("says that CI waits for a maintainer", () => {
    expect(body()).toContain(
      "CI does not run on this PR until a maintainer pushes to the branch or re-runs the workflows",
    );
  });

  it("says when the notes rate no urgency", () => {
    expect(body({ urgency: null })).toContain(
      "The release notes have no urgency line.",
    );
  });

  it("asks for the macOS pin in a geth bump", () => {
    const text = body({ client: "geth", version: "1.17.12" });
    expect(text).toContain("darwin-arm64");
    expect(text).toContain("node-pins: build macOS geth 1.17.12");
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

describe("macGethIssue", () => {
  it("asks for the release dry run on the bump branch", () => {
    const issue = macGethIssue({
      version: "1.17.12",
      commit: "abcdef1234567890",
      branch: "node-pins/geth",
    });
    expect(issue.title).toBe("node-pins: build macOS geth 1.17.12");
    expect(issue.body).toContain("node-pins/geth");
    expect(issue.body).toContain("release.yml");
    expect(issue.body).toContain("abcdef1234567890");
  });
});

describe("prRefusedIssue", () => {
  it("links the pushed branch and the repository setting", () => {
    const issue = prRefusedIssue({
      client: "geth",
      version: "1.17.12",
      branch: "node-pins/geth",
      runUrl: RUN_URL,
    });
    expect(issue.title).toBe("node-pins: open the geth 1.17.12 bump PR");
    expect(issue.body).toContain("node-pins/geth");
    expect(issue.body).toContain(
      "Allow GitHub Actions to create and approve pull requests",
    );
  });
});
