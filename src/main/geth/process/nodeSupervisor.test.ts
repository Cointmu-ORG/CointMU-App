import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { interruptOnWindows, nodeLaunchCommand } from "./nodeSupervisor";

const GETH_PID = 4242;
const GRACE_MS = 15_000;
const READY_WAIT_MS = 300_000;
const SUPERVISOR = join(
  "C:",
  "app",
  "resources",
  "bin",
  "win",
  "node-supervisor.exe",
);
const GETH = join("C:", "u", "node", "bin", "geth-1.17.11", "geth.exe");
const NIMBUS = join(
  "C:",
  "u",
  "node",
  "bin",
  "nimbus-26.11.2",
  "nimbus_beacon_node.exe",
);
const GETH_ARGS = ["--networkid", "1912", "--datadir", "C:\\a b\\node\\geth"];
const NIMBUS_ARGS = ["--data-dir=C:\\a b\\node\\nimbus"];

describe("nodeLaunchCommand", () => {
  it("runs geth under the supervisor on Windows with the geth rule", () => {
    const launch = nodeLaunchCommand({
      child: "geth",
      binaryPath: GETH,
      childArgs: GETH_ARGS,
      platform: "win32",
      graceMs: GRACE_MS,
      readyWaitMs: READY_WAIT_MS,
      supervisor: SUPERVISOR,
      hasFile: (path) => path === SUPERVISOR,
    });

    expect(launch).toEqual({
      file: SUPERVISOR,
      args: [
        "run",
        "--grace-ms",
        "15000",
        "--ready-wait-ms",
        "300000",
        "--child",
        "geth",
        "--",
        GETH,
        ...GETH_ARGS,
      ],
      isSupervised: true,
    });
  });

  it("runs Nimbus under the supervisor with the nimbus rule", () => {
    const launch = nodeLaunchCommand({
      child: "nimbus",
      binaryPath: NIMBUS,
      childArgs: NIMBUS_ARGS,
      platform: "win32",
      graceMs: GRACE_MS,
      readyWaitMs: 0,
      supervisor: SUPERVISOR,
      hasFile: () => true,
    });

    expect(launch.args.slice(5)).toEqual([
      "--child",
      "nimbus",
      "--",
      NIMBUS,
      ...NIMBUS_ARGS,
    ]);
  });

  it("runs the client itself when the supervisor is missing", () => {
    const launch = nodeLaunchCommand({
      child: "geth",
      binaryPath: GETH,
      childArgs: GETH_ARGS,
      platform: "win32",
      graceMs: GRACE_MS,
      readyWaitMs: READY_WAIT_MS,
      supervisor: SUPERVISOR,
      hasFile: () => false,
    });

    expect(launch).toEqual({
      file: GETH,
      args: GETH_ARGS,
      isSupervised: false,
    });
  });

  it.each(["linux", "darwin"] as const)(
    "runs the client itself on %s",
    (platform) => {
      const launch = nodeLaunchCommand({
        child: "geth",
        binaryPath: "/u/node/bin/geth-1.17.11/geth",
        childArgs: GETH_ARGS,
        platform,
        graceMs: GRACE_MS,
        readyWaitMs: READY_WAIT_MS,
        supervisor: SUPERVISOR,
        hasFile: () => true,
      });

      expect(launch.isSupervised).toBe(false);
      expect(launch.file).toBe("/u/node/bin/geth-1.17.11/geth");
    },
  );
});

// Stand-in supervisors are sh scripts, so these run outside Windows; the real
// one is covered by the Windows shutdown check (windowsShutdown.e2e.test.ts).
describe.skipIf(process.platform === "win32")("interruptOnWindows", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "cointmu-supervisor-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function fakeSupervisor(exitCode: number): Promise<string> {
    const supervisor = join(dir, "node-supervisor");
    const script = `#!/bin/sh\necho "$@" > "${dir}/args"\nexit ${exitCode}\n`;
    await writeFile(supervisor, script);
    await chmod(supervisor, 0o755);
    return supervisor;
  }

  it("runs `interrupt --child geth <pid>` and reports a sent interrupt", async () => {
    const supervisor = await fakeSupervisor(0);

    const isInterrupted = await interruptOnWindows(
      GETH_PID,
      supervisor,
      "geth",
    );

    expect(isInterrupted).toBe(true);
    expect((await readFile(join(dir, "args"), "utf8")).trim()).toBe(
      `interrupt --child geth ${GETH_PID}`,
    );
  });

  it("names Nimbus, so the supervisor sends it CTRL_C", async () => {
    const supervisor = await fakeSupervisor(0);

    await interruptOnWindows(GETH_PID, supervisor, "nimbus");

    expect((await readFile(join(dir, "args"), "utf8")).trim()).toBe(
      `interrupt --child nimbus ${GETH_PID}`,
    );
  });

  it("reports failure when the supervisor refuses", async () => {
    const supervisor = await fakeSupervisor(4);

    expect(await interruptOnWindows(GETH_PID, supervisor, "geth")).toBe(false);
  });

  it("reports failure when the supervisor is missing", async () => {
    expect(
      await interruptOnWindows(GETH_PID, join(dir, "missing"), "geth"),
    ).toBe(false);
  });
});
