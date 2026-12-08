import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// publish.sh runs against a throwaway repo with a local bare remote, and a
// fake gh that logs its arguments and answers from FAKE_* env vars.
const REPO = "owner/repo";
const BASE = "main";
const BRANCH = "node-pins/geth";
const TITLE = "chore(node): bump geth to 1.17.12";
const MAC_TITLE = "node-pins: build macOS geth 1.17.12";
const REFUSED_TITLE = "node-pins: open the geth 1.17.12 bump PR";
const FAILED_TITLE = "node-pins: geth 1.17.12 failed a check";
const EXISTING_ISSUE = 12;
const OPEN_PR = 7;
const FAKE_GH = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_GH_LOG"
case "$1 $2" in
  "pr list") echo "$FAKE_OPEN_PR" ;;
  "issue list") echo "$FAKE_OPEN_ISSUES" ;;
  "pr create") [ -z "$FAKE_PR_CREATE_FAILS" ] || exit 1 ;;
esac
`;

let root;

function write(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function git(cwd, ...args) {
  return execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
    { cwd, encoding: "utf8", stdio: "pipe" },
  );
}

function setUpRepo() {
  const repo = join(root, "repo");
  const remote = join(root, "remote.git");
  git(root, "init", "--quiet", "--bare", remote);
  git(root, "init", "--quiet", "-b", BASE, repo);
  write(join(repo, "resources/node-binaries/pins.json"), "old pins\n");
  write(join(repo, "scripts/mac-geth/geth.env"), "old env\n");
  mkdirSync(join(repo, "scripts/node-pins"));
  copyFileSync(
    join(__dirname, "publish.sh"),
    join(repo, "scripts/node-pins/publish.sh"),
  );
  git(repo, "add", ".");
  git(repo, "commit", "--quiet", "-m", "base");
  git(repo, "remote", "add", "origin", remote);
  git(repo, "push", "--quiet", "origin", BASE);
}

function writeResult(status) {
  const out = join(root, "out");
  write(join(out, "result.json"), JSON.stringify({ status, client: "geth" }));
  const files = {
    "pins.json": "new pins\n",
    "geth.env": "new env\n",
    "branch.txt": BRANCH,
    "pr-title.txt": TITLE,
    "pr-body.md": "body",
    "mac-issue-title.txt": MAC_TITLE,
    "mac-issue-body.md": "mac body",
    "refused-issue-title.txt": REFUSED_TITLE,
    "refused-issue-body.md": "refused body",
    "issue-title.txt": FAILED_TITLE,
    "issue-body.md": "failed body",
  };
  for (const [name, text] of Object.entries(files)) {
    write(join(out, name), text);
  }
}

/** Runs publish.sh and returns the gh calls, one line each. */
function publish(status, fake = {}) {
  writeResult(status);
  const bin = join(root, "bin");
  write(join(bin, "gh"), FAKE_GH);
  chmodSync(join(bin, "gh"), 0o755);
  const log = join(root, "gh.log");
  write(log, "");
  const run = spawnSync(
    "bash",
    [join(root, "repo/scripts/node-pins/publish.sh"), join(root, "out")],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        BASE_BRANCH: BASE,
        GITHUB_REPOSITORY: REPO,
        FAKE_GH_LOG: log,
        FAKE_OPEN_PR: fake.openPr ?? "{}",
        FAKE_OPEN_ISSUES: fake.openIssues ?? "[]",
        FAKE_PR_CREATE_FAILS: fake.prCreateFails ? "1" : "",
      },
    },
  );
  expect(run.status, run.stderr).toBe(0);
  return readFileSync(log, "utf8").trim().split("\n");
}

function remoteFile(path) {
  return git(join(root, "remote.git"), "show", `${BRANCH}:${path}`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "publish-test-"));
  setUpRepo();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("publish.sh", () => {
  it("pushes the bump branch, opens the PR and the macOS issue", () => {
    const calls = publish("bump");

    expect(remoteFile("resources/node-binaries/pins.json")).toBe("new pins\n");
    expect(remoteFile("scripts/mac-geth/geth.env")).toBe("new env\n");
    expect(calls).toContain(
      `pr create --repo ${REPO} --base ${BASE} --head ${BRANCH} --title ${TITLE} --body-file ${join(root, "out/pr-body.md")}`,
    );
    expect(
      calls.some((c) => c.includes(`issue create`) && c.includes(MAC_TITLE)),
    ).toBe(true);
  });

  it("changes nothing when the PR for this version is open", () => {
    const calls = publish("bump", {
      openPr: JSON.stringify({ number: OPEN_PR, title: TITLE }),
    });

    expect(calls).toHaveLength(1);
    expect(() => remoteFile("resources/node-binaries/pins.json")).toThrow();
  });

  it("updates the open PR of an older version instead of opening one", () => {
    const calls = publish("bump", {
      openPr: JSON.stringify({
        number: OPEN_PR,
        title: "chore(node): bump geth to 1.17.11",
      }),
    });

    expect(
      calls.some((c) =>
        c.startsWith(`api --method PATCH repos/${REPO}/pulls/${OPEN_PR}`),
      ),
    ).toBe(true);
    expect(calls.some((c) => c.startsWith("pr create"))).toBe(false);
    expect(remoteFile("resources/node-binaries/pins.json")).toBe("new pins\n");
  });

  it("opens an issue that links the branch when GitHub refuses the PR", () => {
    const calls = publish("bump", { prCreateFails: true });

    expect(
      calls.some(
        (c) => c.includes("issue create") && c.includes(REFUSED_TITLE),
      ),
    ).toBe(true);
  });

  it("comments on the open issue of the same failed check", () => {
    const calls = publish("failed", {
      openIssues: JSON.stringify([
        { number: EXISTING_ISSUE, title: FAILED_TITLE },
      ]),
    });

    expect(calls).toContain(
      `issue comment ${EXISTING_ISSUE} --repo ${REPO} --body-file ${join(root, "out/issue-body.md")}`,
    );
    expect(calls.some((c) => c.startsWith("issue create"))).toBe(false);
  });

  it("opens an issue for a new failed check", () => {
    const calls = publish("failed");

    expect(
      calls.some(
        (c) => c.startsWith("issue create") && c.includes(FAILED_TITLE),
      ),
    ).toBe(true);
  });
});
