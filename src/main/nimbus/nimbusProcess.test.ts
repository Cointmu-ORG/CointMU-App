import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NIMBUS_GRACEFUL_TIMEOUT_MS,
  SUPERVISOR_EXIT_MARGIN_MS,
} from "../geth/process/orphanedGeth";
import { type NimbusSpawnOptions, spawnNimbus } from "./nimbusProcess";

const PID = 4242;
const LAUNCH = { binaryPath: "/bin/nimbus_beacon_node", env: {} };

interface FakeChild extends EventEmitter {
  pid: number;
  stdin: PassThrough;
  stdout: PassThrough;
  stderr: PassThrough;
  kill: ReturnType<typeof vi.fn>;
}

function fakeChild(): FakeChild {
  return Object.assign(new EventEmitter(), {
    pid: PID,
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(() => true),
  });
}

let root: string;
let child: FakeChild;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cointmu-nimbus-proc-"));
  child = fakeChild();
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

function options(over: Partial<NimbusSpawnOptions> = {}): NimbusSpawnOptions {
  return {
    args: ["--network=/n"],
    nodeRoot: root,
    resolveLaunch: async () => LAUNCH,
    spawn: vi.fn(() => child as unknown as ChildProcess),
    platform: "linux",
    supervisor: "/missing/node-supervisor.exe",
    onLine: () => undefined,
    ...over,
  };
}

describe("spawnNimbus", () => {
  it("writes nimbus.pid", async () => {
    await spawnNimbus(options());

    expect(readFileSync(join(root, "nimbus.pid"), "utf8")).toBe(String(PID));
  });

  it("refuses to spawn when the binary sha256 check fails", async () => {
    const spawn = vi.fn();

    const handle = await spawnNimbus(
      options({ resolveLaunch: async () => null, spawn }),
    );

    expect(handle).toBeNull();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("passes every output line on", async () => {
    const lines: string[] = [];
    await spawnNimbus(options({ onLine: (line) => lines.push(line) }));

    child.stdout.write("INF first\nINF sec");
    child.stderr.write("WRN other\n");
    child.stdout.write("ond\n");

    expect(lines).toEqual(["INF first", "WRN other", "INF second"]);
  });

  it("resolves exited with the code and forgets the PID file", async () => {
    const handle = await spawnNimbus(options());

    child.emit("exit", 129, null);

    await expect(handle?.exited).resolves.toBe(129);
    expect(existsSync(join(root, "nimbus.pid"))).toBe(false);
  });

  it("resolves exited with null when the process cannot start", async () => {
    const handle = await spawnNimbus(options());

    child.emit("error", Object.assign(new Error("spawn"), { code: "EACCES" }));

    await expect(handle?.exited).resolves.toBeNull();
  });

  it("interrupts with SIGINT and kills after the grace period", async () => {
    vi.useFakeTimers();
    const handle = await spawnNimbus(options());

    const stopping = handle?.stop();
    expect(child.kill).toHaveBeenCalledWith("SIGINT");
    await vi.advanceTimersByTimeAsync(NIMBUS_GRACEFUL_TIMEOUT_MS);
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    child.emit("exit", null, "SIGKILL");

    await expect(stopping).resolves.toBeUndefined();
  });

  it("does not kill a Nimbus that exits within the grace period", async () => {
    vi.useFakeTimers();
    const handle = await spawnNimbus(options());

    const stopping = handle?.stop();
    child.emit("exit", 0, null);
    await vi.advanceTimersByTimeAsync(NIMBUS_GRACEFUL_TIMEOUT_MS);

    await expect(stopping).resolves.toBeUndefined();
    expect(child.kill).not.toHaveBeenCalledWith("SIGKILL");
  });

  it("stops a supervised Nimbus by closing the supervisor's stdin", async () => {
    vi.useFakeTimers();
    const handle = await spawnNimbus(
      options({ platform: "win32", supervisor: process.execPath }),
    );

    void handle?.stop();

    expect(child.stdin.destroyed).toBe(true);
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(
      NIMBUS_GRACEFUL_TIMEOUT_MS + SUPERVISOR_EXIT_MARGIN_MS,
    );
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
  });
});
