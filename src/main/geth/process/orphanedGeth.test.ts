import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NodeClient } from "../../nodeBinaries";
import {
  NIMBUS_GRACEFUL_TIMEOUT_MS,
  isOwnNodeCommandLine,
  isSupervisorCommandLine,
  orphanStopMethod,
  stopNodeOrphans,
  stopOrphanedNode,
  type OrphanTarget,
} from "./orphanedGeth";
import {
  parsePidFile,
  removeNodePidFile,
  writeNodePidFile,
} from "./nodePidFile";

/** The 1.x matcher test lines name geth. */
function isOwnGethCommandLine(
  line: string,
  root: string,
  platform: NodeJS.Platform,
): boolean {
  return isOwnNodeCommandLine(line, "geth", root, platform);
}

function stopOrphanedGeth(
  root: string,
  gracefulTimeoutMs = 15_000,
  supervisor?: string,
): Promise<boolean> {
  return stopOrphanedNode({
    client: "geth",
    root,
    gracefulTimeoutMs,
    supervisor,
  });
}

const writeGethPidFile = (root: string, pid: number): void =>
  writeNodePidFile("geth", root, pid);

const LINUX_ROOT = "/home/u/.config/CointMU/cointmu-chaindata";
const MAC_ROOT =
  "/Users/u/Library/Application Support/CointMU/cointmu-chaindata";
const WIN_ROOT = "C:\\Users\\u\\AppData\\Roaming\\CointMU\\cointmu-chaindata";
const SHORT_GRACE_MS = 300;

describe("parsePidFile", () => {
  it.each([
    ["4242", 4242],
    [" 4242\n", 4242],
    ["", null],
    ["0", null],
    ["-1", null],
    ["12abc", null],
    ["99999999999999999999", null],
  ])("parses %j as %j", (text, pid) => {
    expect(parsePidFile(text)).toBe(pid);
  });
});

describe("isOwnGethCommandLine", () => {
  it("accepts our geth on Linux (NUL-separated /proc cmdline)", () => {
    const line = [
      "/tmp/.mount_CointMabc/resources/bin/linux/geth",
      "--networkid",
      "1912",
      "--datadir",
      `${LINUX_ROOT}/1912`,
      "",
    ].join("\0");
    expect(isOwnGethCommandLine(line, LINUX_ROOT, "linux")).toBe(true);
  });

  it("accepts our geth on macOS, whose data root contains a space", () => {
    const line = `/Applications/CointMU.app/Contents/Resources/bin/mac/geth --networkid 1912 --datadir ${MAC_ROOT}/1912 --port 30303`;
    expect(isOwnGethCommandLine(line, MAC_ROOT, "darwin")).toBe(true);
  });

  it("accepts our geth on Windows: quoted paths, any case", () => {
    const line = `"C:\\Program Files\\CointMU\\resources\\bin\\win\\GETH.EXE" --networkid 1912 --datadir "${WIN_ROOT.toLowerCase()}\\1912" --port 30303`;
    expect(isOwnGethCommandLine(line, WIN_ROOT, "win32")).toBe(true);
  });

  it.each([
    ["another program", `/usr/bin/sleep --datadir ${LINUX_ROOT}/1912`],
    ["geth on another datadir", `/usr/bin/geth --datadir /srv/geth/1912`],
    [
      "a sibling folder sharing the prefix",
      `/usr/bin/geth --datadir ${LINUX_ROOT}-old/1912`,
    ],
    ["geth without a datadir", "/usr/bin/geth --networkid 1912"],
    [
      "a program whose name only ends in geth",
      `/usr/bin/notgeth --datadir ${LINUX_ROOT}/1912`,
    ],
    ["an empty command line", ""],
  ])("rejects %s", (_, line) => {
    expect(isOwnGethCommandLine(line, LINUX_ROOT, "linux")).toBe(false);
  });

  it("accepts a macOS install under a folder with spaces (ps adds no quotes)", () => {
    const line = `/Users/u/My Apps/CointMU.app/Contents/Resources/bin/mac/geth --networkid 1912 --datadir ${MAC_ROOT}/1912`;
    expect(isOwnGethCommandLine(line, MAC_ROOT, "darwin")).toBe(true);
  });

  it("is case-sensitive outside Windows", () => {
    const line = `/usr/bin/geth --datadir ${LINUX_ROOT.toUpperCase()}/1912`;
    expect(isOwnGethCommandLine(line, LINUX_ROOT, "linux")).toBe(false);
  });

  it("accepts the 2.0 geth from the binary cache, datadir in the node root", () => {
    const line = [
      `${NODE_ROOT}/bin/geth-1.17.11/geth`,
      "--datadir",
      `${NODE_ROOT}/geth`,
      "",
    ].join("\0");
    expect(isOwnNodeCommandLine(line, "geth", NODE_ROOT, "linux")).toBe(true);
  });

  it("does not take our Nimbus for geth", () => {
    expect(isOwnNodeCommandLine(NIMBUS_LINUX, "geth", NODE_ROOT, "linux")).toBe(
      false,
    );
  });
});

const NODE_ROOT = "/home/u/.config/CointMU/node";
const NIMBUS_BIN = `${NODE_ROOT}/bin/nimbus-26.11.2/nimbus_beacon_node`;
const NIMBUS_LINUX = [
  NIMBUS_BIN,
  "--network=/x/chain-config",
  `--data-dir=${NODE_ROOT}/nimbus`,
  "--tcp-port=9000",
  "",
].join("\0");
const WIN_NODE_ROOT = "C:\\Users\\A B\\AppData\\Roaming\\CointMU\\node";

describe("isOwnNodeCommandLine for Nimbus", () => {
  it.each([
    ["Linux, --data-dir=", NIMBUS_LINUX, NODE_ROOT, "linux"],
    [
      "Linux, --data-dir as its own argument",
      [NIMBUS_BIN, "--data-dir", `${NODE_ROOT}/nimbus`].join("\0"),
      NODE_ROOT,
      "linux",
    ],
    [
      "Windows under node-supervisor.exe, quoted, any case",
      `"C:\\Program Files\\CointMU\\resources\\bin\\win\\node-supervisor.exe" run --grace-ms 15000 --ready-wait-ms 0 --child nimbus -- "${WIN_NODE_ROOT}\\bin\\nimbus-26.11.2\\NIMBUS_BEACON_NODE.EXE" "--data-dir=${WIN_NODE_ROOT.toLowerCase()}\\nimbus"`,
      WIN_NODE_ROOT,
      "win32",
    ],
  ] as const)("accepts our Nimbus: %s", (_, line, root, platform) => {
    expect(isOwnNodeCommandLine(line, "nimbus", root, platform)).toBe(true);
  });

  it.each([
    ["Nimbus on another data dir", `${NIMBUS_BIN} --data-dir=/srv/nimbus`],
    [
      "a sibling root sharing the prefix",
      `${NIMBUS_BIN} --data-dir=${NODE_ROOT}-old/nimbus`,
    ],
    [
      "another program with our data dir",
      `/usr/bin/sleep --data-dir=${NODE_ROOT}/nimbus`,
    ],
    [
      "the validator client, not the beacon node",
      `/usr/bin/nimbus_validator_client --data-dir=${NODE_ROOT}/nimbus`,
    ],
    ["geth in our node root", `/x/geth --datadir ${NODE_ROOT}/geth`],
    ["Nimbus without a data dir", NIMBUS_BIN],
  ])("rejects %s", (_, line) => {
    expect(isOwnNodeCommandLine(line, "nimbus", NODE_ROOT, "linux")).toBe(
      false,
    );
  });
});

// What Win32_Process reports for the app's processes: libuv quotes every
// argument that holds a space.
const WIN_SPACED_ROOT =
  "C:\\Users\\A B\\AppData\\Roaming\\CointMU\\cointmu-chaindata";
const WIN_BIN = "C:\\Program Files\\CointMU\\resources\\bin\\win";
const GETH_ARGS = `--networkid 1912 --datadir "${WIN_SPACED_ROOT}\\1912" --port 30303`;
const SUPERVISED_GETH = `"${WIN_BIN}\\geth-supervisor.exe" run --grace-ms 15000 -- "${WIN_BIN}\\geth.exe" ${GETH_ARGS}`;
const UNSUPERVISED_GETH = `"${WIN_BIN}\\geth.exe" ${GETH_ARGS}`;

describe("a Windows PID file naming the supervisor or geth", () => {
  it.each([
    ["the supervisor", SUPERVISED_GETH],
    ["geth without a supervisor", UNSUPERVISED_GETH],
    [
      "the supervisor installed without spaces",
      `C:\\CointMU\\geth-supervisor.exe run --grace-ms 15000 -- C:\\CointMU\\geth.exe --datadir ${WIN_ROOT}\\1912`,
    ],
  ])("accepts %s as our geth", (_label, line) => {
    const root = line.includes(WIN_SPACED_ROOT) ? WIN_SPACED_ROOT : WIN_ROOT;
    expect(isOwnGethCommandLine(line, root, "win32")).toBe(true);
  });

  it.each([
    [
      "another program named like the supervisor",
      `"${WIN_BIN}\\my-geth-supervisor.exe" run -- "${WIN_BIN}\\mygeth.exe" ${GETH_ARGS}`,
    ],
    [
      "the supervisor running geth on another datadir",
      `"${WIN_BIN}\\geth-supervisor.exe" run --grace-ms 15000 -- "${WIN_BIN}\\geth.exe" --datadir "D:\\chains\\1912"`,
    ],
    [
      "a sibling data root sharing the prefix",
      `"${WIN_BIN}\\geth.exe" --datadir "${WIN_SPACED_ROOT}-old\\1912"`,
    ],
    [
      "an editor opening a file in the datadir",
      `"C:\\Windows\\notepad.exe" "${WIN_SPACED_ROOT}\\1912\\geth.log"`,
    ],
  ])("rejects %s", (_label, line) => {
    expect(isOwnGethCommandLine(line, WIN_SPACED_ROOT, "win32")).toBe(false);
  });

  it("waits for the supervisor, which is already stopping geth", () => {
    expect(isSupervisorCommandLine(SUPERVISED_GETH)).toBe(true);
    expect(orphanStopMethod(SUPERVISED_GETH, "win32")).toBe("await-supervisor");
  });

  it("interrupts a geth that runs without a supervisor", () => {
    expect(isSupervisorCommandLine(UNSUPERVISED_GETH)).toBe(false);
    expect(orphanStopMethod(UNSUPERVISED_GETH, "win32")).toBe("interrupt");
  });

  it("waits for the 2.0 node-supervisor.exe too", () => {
    const line = `"${WIN_BIN}\\node-supervisor.exe" run --grace-ms 15000 --ready-wait-ms 300000 --child geth -- "${WIN_BIN}\\geth.exe" ${GETH_ARGS}`;
    expect(isSupervisorCommandLine(line)).toBe(true);
    expect(isOwnGethCommandLine(line, WIN_SPACED_ROOT, "win32")).toBe(true);
    expect(orphanStopMethod(line, "win32")).toBe("await-supervisor");
  });

  it("does not take a program with a longer name for the supervisor", () => {
    const line = `"${WIN_BIN}\\my-geth-supervisor.exe" run -- x`;
    expect(isSupervisorCommandLine(line)).toBe(false);
  });

  it("only counts the supervisor as the executable, not as an argument", () => {
    const line = `"C:\\Windows\\notepad.exe" "${WIN_BIN}\\geth-supervisor.exe"`;
    expect(isSupervisorCommandLine(line)).toBe(false);
  });

  it("signals geth outside Windows", () => {
    expect(orphanStopMethod("/usr/bin/geth --datadir /x", "linux")).toBe(
      "signal",
    );
  });
});

describe("PID file", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "cointmu-pid-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it.each(["geth", "nimbus"] as const)(
    "is removed by the %s it names",
    async (client) => {
      writeNodePidFile(client, root, 4242);
      expect(await readFile(join(root, `${client}.pid`), "utf8")).toBe("4242");

      removeNodePidFile(client, root, 4242);

      expect(existsSync(join(root, `${client}.pid`))).toBe(false);
    },
  );

  it("is kept when a newer geth already replaced it", () => {
    writeGethPidFile(root, 5000);

    removeNodePidFile("geth", root, 4242);

    expect(existsSync(join(root, "geth.pid"))).toBe(true);
  });

  it("keeps one file per client", async () => {
    writeNodePidFile("geth", root, 1);
    writeNodePidFile("nimbus", root, 2);

    removeNodePidFile("geth", root, 1);

    expect(existsSync(join(root, "geth.pid"))).toBe(false);
    expect(await readFile(join(root, "nimbus.pid"), "utf8")).toBe("2");
  });
});

describe("stopNodeOrphans", () => {
  const target = (client: NodeClient, root: string): OrphanTarget => ({
    client,
    root,
    gracefulTimeoutMs: NIMBUS_GRACEFUL_TIMEOUT_MS,
  });
  const NIMBUS = target("nimbus", NODE_ROOT);
  const GETH = target("geth", NODE_ROOT);
  const LEGACY = target("geth", LINUX_ROOT);

  it("stops each orphan in the order given, one after the other", async () => {
    const events: string[] = [];
    const stopOne = vi.fn(async (t: OrphanTarget) => {
      events.push(`start ${t.client} ${t.root}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push(`done ${t.client} ${t.root}`);
      return t.client === "nimbus";
    });

    const stopped = await stopNodeOrphans([NIMBUS, GETH, LEGACY], stopOne);

    expect(stopped).toEqual([NIMBUS]);
    expect(events).toEqual([
      `start nimbus ${NODE_ROOT}`,
      `done nimbus ${NODE_ROOT}`,
      `start geth ${NODE_ROOT}`,
      `done geth ${NODE_ROOT}`,
      `start geth ${LINUX_ROOT}`,
      `done geth ${LINUX_ROOT}`,
    ]);
  });

  it("touches no geth while a Nimbus orphan is not confirmed gone", async () => {
    const stopOne = vi.fn(async (t: OrphanTarget) => {
      if (t.client === "nimbus") throw new Error("nimbus 77 is still running");
      return false;
    });

    await expect(
      stopNodeOrphans([NIMBUS, GETH, LEGACY], stopOne),
    ).rejects.toThrow("nimbus 77 is still running");
    expect(stopOne).toHaveBeenCalledTimes(1);
  });
});

// Real processes: a symlink named "geth" to node gives a process whose
// /proc cmdline looks like ours, so the identity check and signals are real.
describe.runIf(process.platform === "linux")("stopOrphanedGeth", () => {
  let root: string;
  let children: ChildProcess[];

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "cointmu-orphan-"));
    children = [];
    await symlink(process.execPath, join(root, "geth"));
  });

  afterEach(async () => {
    children.forEach((child) => child.kill("SIGKILL"));
    await rm(root, { recursive: true, force: true });
  });

  /** Starts a fake geth and resolves once its SIGINT handler is installed. */
  async function startFakeGeth(options: {
    datadir: string;
    ignoreSigint?: boolean;
  }): Promise<ChildProcess> {
    const script = join(root, "fake-geth.js");
    const onSigint = options.ignoreSigint ? "" : "process.exit(0)";
    await writeFile(
      script,
      `process.on("SIGINT", () => { ${onSigint} });
       setInterval(() => {}, 1000);
       process.stdout.write("ready");`,
    );
    const child = spawn(
      join(root, "geth"),
      [script, "--datadir", options.datadir],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    children.push(child);
    await new Promise((resolve) => child.stdout?.once("data", resolve));
    return child;
  }

  /** Resolves with the signal that ended the child (null for a clean exit). */
  function exitSignal(child: ChildProcess): Promise<NodeJS.Signals | null> {
    return new Promise((resolve) =>
      child.once("exit", (_, signal) => resolve(signal)),
    );
  }

  it("stops our leftover geth with SIGINT and clears the record", async () => {
    const geth = await startFakeGeth({ datadir: join(root, "1912") });
    const exited = exitSignal(geth);
    writeGethPidFile(root, geth.pid ?? -1);

    await stopOrphanedGeth(root, SHORT_GRACE_MS);

    expect(await exited).toBeNull();
    expect(geth.exitCode).toBe(0);
    expect(existsSync(join(root, "geth.pid"))).toBe(false);
  });

  it("stops a 1.x orphan when the bundled geth no longer exists", async () => {
    // 2.0 ships no geth; the supervisor is only used on Windows.
    const missingGeth = join(root, "missing-bin", "geth");
    const supervisor = join(root, "missing-bin", "node-supervisor.exe");
    const geth = await startFakeGeth({ datadir: join(root, "1912") });
    const exited = exitSignal(geth);
    writeGethPidFile(root, geth.pid ?? -1);

    await stopOrphanedGeth(root, SHORT_GRACE_MS, supervisor);

    expect(existsSync(missingGeth)).toBe(false);
    expect(await exited).toBeNull();
    expect(geth.exitCode).toBe(0);
    expect(existsSync(join(root, "geth.pid"))).toBe(false);
    // Stopped once: a second run finds no PID file and does nothing.
    await expect(
      stopOrphanedGeth(root, SHORT_GRACE_MS, supervisor),
    ).resolves.toBe(false);
  });

  it("kills a geth that ignores SIGINT", async () => {
    const geth = await startFakeGeth({
      datadir: join(root, "1912"),
      ignoreSigint: true,
    });
    const exited = exitSignal(geth);
    writeGethPidFile(root, geth.pid ?? -1);

    await stopOrphanedGeth(root, SHORT_GRACE_MS);

    expect(await exited).toBe("SIGKILL");
  });

  it("leaves a process that is not our geth alone", async () => {
    const other = await startFakeGeth({ datadir: "/srv/other-geth" });
    writeGethPidFile(root, other.pid ?? -1);

    await stopOrphanedGeth(root, SHORT_GRACE_MS);

    expect(other.exitCode).toBeNull();
    expect(other.signalCode).toBeNull();
    expect(existsSync(join(root, "geth.pid"))).toBe(false);
  });

  it("drops the record of a geth that is already gone", async () => {
    const geth = await startFakeGeth({ datadir: join(root, "1912") });
    const pid = geth.pid ?? -1;
    const exited = exitSignal(geth);
    geth.kill("SIGKILL");
    await exited;
    writeGethPidFile(root, pid);

    await stopOrphanedGeth(root, SHORT_GRACE_MS);

    expect(existsSync(join(root, "geth.pid"))).toBe(false);
  });

  describe("when the command line query fails (#216)", () => {
    const realPlatform = process.platform;

    // The macOS path runs `ps` from PATH; this one always fails, as a
    // PowerShell query does on Windows when it times out.
    beforeEach(async () => {
      await writeFile(join(root, "ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      vi.stubEnv("PATH", root);
      Object.defineProperty(process, "platform", { value: "darwin" });
    });

    afterEach(() => {
      Object.defineProperty(process, "platform", { value: realPlatform });
      vi.unstubAllEnvs();
    });

    it("refuses to go on while the process lives, and keeps the record", async () => {
      const geth = await startFakeGeth({ datadir: join(root, "1912") });
      writeGethPidFile(root, geth.pid ?? -1);

      await expect(stopOrphanedGeth(root, SHORT_GRACE_MS)).rejects.toThrow(
        `Could not read the command line of process ${geth.pid}`,
      );

      expect(geth.exitCode).toBeNull();
      expect(existsSync(join(root, "geth.pid"))).toBe(true);
    });

    it("drops the record of a process that is gone", async () => {
      const geth = await startFakeGeth({ datadir: join(root, "1912") });
      const exited = exitSignal(geth);
      geth.kill("SIGKILL");
      await exited;
      writeGethPidFile(root, geth.pid ?? -1);

      await expect(stopOrphanedGeth(root, SHORT_GRACE_MS)).resolves.toBe(false);

      expect(existsSync(join(root, "geth.pid"))).toBe(false);
    });
  });

  it("waits for a repairing geth to open IPC before SIGINT (#156)", async () => {
    // Like geth 1.10.26: no SIGINT handler until stack.Start opens IPC.
    const ipcPath = join(root, "geth.ipc");
    const script = join(root, "repairing-geth.js");
    await writeFile(
      script,
      `const net = require("node:net");
       setInterval(() => {}, 1000);
       process.stdout.write("started");
       setTimeout(() => {
         process.on("SIGINT", () => process.exit(0));
         net.createServer((s) => s.on("data", (c) => s.write(JSON.stringify(
           { jsonrpc: "2.0", id: JSON.parse(String(c)).id, result: {} }) + "\\n")))
           .listen(${JSON.stringify(ipcPath)});
       }, 1500);`,
    );
    const geth = spawn(
      join(root, "geth"),
      [script, "--datadir", join(root, "1912"), "--ipcpath", ipcPath],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    children.push(geth);
    await new Promise((resolve) => geth.stdout?.once("data", resolve));
    const exited = exitSignal(geth);
    writeGethPidFile(root, geth.pid ?? -1);

    await stopOrphanedGeth(root, SHORT_GRACE_MS);

    expect(await exited).toBeNull();
    expect(geth.exitCode).toBe(0);
  });

  it("does nothing without a record", async () => {
    await expect(stopOrphanedGeth(root)).resolves.toBe(false);
  });

  /** A fake nimbus_beacon_node: no IPC endpoint, SIGINT handled or not. */
  async function startFakeNimbus(ignoreSigint: boolean): Promise<ChildProcess> {
    await symlink(process.execPath, join(root, "nimbus_beacon_node"));
    const script = join(root, "fake-nimbus.js");
    await writeFile(
      script,
      `process.on("SIGINT", () => { ${ignoreSigint ? "" : "process.exit(0)"} });
       setInterval(() => {}, 1000);
       process.stdout.write("ready");`,
    );
    const nimbus = spawn(
      join(root, "nimbus_beacon_node"),
      [script, `--data-dir=${join(root, "nimbus")}`],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    children.push(nimbus);
    await new Promise((resolve) => nimbus.stdout?.once("data", resolve));
    return nimbus;
  }

  it("stops our leftover Nimbus with SIGINT at once and clears nimbus.pid", async () => {
    const nimbus = await startFakeNimbus(false);
    const exited = exitSignal(nimbus);
    writeNodePidFile("nimbus", root, nimbus.pid ?? -1);

    const stopped = await stopOrphanedNode({
      client: "nimbus",
      root,
      gracefulTimeoutMs: SHORT_GRACE_MS,
    });

    expect(stopped).toBe(true);
    expect(await exited).toBeNull();
    expect(nimbus.exitCode).toBe(0);
    expect(existsSync(join(root, "nimbus.pid"))).toBe(false);
  });

  it("kills a Nimbus that ignores SIGINT", async () => {
    const nimbus = await startFakeNimbus(true);
    const exited = exitSignal(nimbus);
    writeNodePidFile("nimbus", root, nimbus.pid ?? -1);

    await stopOrphanedNode({
      client: "nimbus",
      root,
      gracefulTimeoutMs: SHORT_GRACE_MS,
    });

    expect(await exited).toBe("SIGKILL");
  });

  it("leaves geth alone when nimbus.pid names it", async () => {
    const geth = await startFakeGeth({ datadir: join(root, "geth") });
    writeNodePidFile("nimbus", root, geth.pid ?? -1);

    const stopped = await stopOrphanedNode({
      client: "nimbus",
      root,
      gracefulTimeoutMs: SHORT_GRACE_MS,
    });

    expect(stopped).toBe(false);
    expect(geth.exitCode).toBeNull();
    expect(geth.signalCode).toBeNull();
  });
});
