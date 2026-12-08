import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// publish.sh runs with a fake gh that logs its arguments and answers
// `issue list` from FAKE_OPEN_ISSUES.
const REPO = "owner/repo";
const TITLE = "chore(node): bump geth to 1.17.12";
const OLDER_TITLE = "chore(node): bump geth to 1.17.11";
const NIMBUS_TITLE = "chore(node): bump nimbus to 26.12.0";
const FAILED_TITLE = "node-pins: geth 1.17.12 check failed";
const EXISTING_ISSUE = 12;
const FAKE_GH = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_GH_LOG"
if [ "$1 $2" = "issue list" ]; then echo "$FAKE_OPEN_ISSUES"; fi
`;

let root;

/** Runs publish.sh and returns the gh calls, one line each. */
function publish({ status, title, openIssues = [] }) {
  const out = join(root, "out");
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "result.json"),
    JSON.stringify({ status, client: "geth" }),
  );
  writeFileSync(join(out, "issue-title.txt"), title);
  writeFileSync(join(out, "issue-body.md"), "body");
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "gh"), FAKE_GH);
  chmodSync(join(bin, "gh"), 0o755);
  const log = join(root, "gh.log");
  writeFileSync(log, "");
  const run = spawnSync("bash", [join(__dirname, "publish.sh"), out], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      GITHUB_REPOSITORY: REPO,
      FAKE_GH_LOG: log,
      FAKE_OPEN_ISSUES: JSON.stringify(openIssues),
    },
  });
  expect(run.status, run.stderr).toBe(0);
  return readFileSync(log, "utf8").trim().split("\n");
}

const bodyFile = () => join(root, "out/issue-body.md");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "publish-test-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("publish.sh", () => {
  it("does nothing when the pin is current", () => {
    expect(publish({ status: "current", title: "" })).toEqual([""]);
  });

  it("opens the bump issue", () => {
    const calls = publish({ status: "bump", title: TITLE });

    expect(calls).toContain(
      `issue create --repo ${REPO} --title ${TITLE} --body-file ${bodyFile()}`,
    );
  });

  it("changes nothing when the issue for this version is open", () => {
    const calls = publish({
      status: "bump",
      title: TITLE,
      openIssues: [{ number: EXISTING_ISSUE, title: TITLE }],
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^issue list/);
  });

  it("updates the open issue of an older version instead of opening one", () => {
    const calls = publish({
      status: "bump",
      title: TITLE,
      openIssues: [{ number: EXISTING_ISSUE, title: OLDER_TITLE }],
    });

    expect(calls).toContain(
      `api --method PATCH repos/${REPO}/issues/${EXISTING_ISSUE} -f title=${TITLE} -F body=@${bodyFile()}`,
    );
    expect(calls.some((c) => c.startsWith("issue create"))).toBe(false);
  });

  it("leaves the other client's bump issue alone", () => {
    const calls = publish({
      status: "bump",
      title: TITLE,
      openIssues: [{ number: EXISTING_ISSUE, title: NIMBUS_TITLE }],
    });

    expect(calls.some((c) => c.startsWith("issue create"))).toBe(true);
    expect(calls.some((c) => c.startsWith("api"))).toBe(false);
  });

  it("comments on the open issue of the same failed check", () => {
    const calls = publish({
      status: "failed",
      title: FAILED_TITLE,
      openIssues: [{ number: EXISTING_ISSUE, title: FAILED_TITLE }],
    });

    expect(calls).toContain(
      `issue comment ${EXISTING_ISSUE} --repo ${REPO} --body-file ${bodyFile()}`,
    );
    expect(calls.some((c) => c.startsWith("issue create"))).toBe(false);
  });

  it("opens an issue for a new failed check", () => {
    const calls = publish({ status: "failed", title: FAILED_TITLE });

    expect(calls).toContain(
      `issue create --repo ${REPO} --title ${FAILED_TITLE} --body-file ${bodyFile()}`,
    );
  });
});
