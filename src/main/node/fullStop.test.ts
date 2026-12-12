import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NIMBUS_GRACEFUL_TIMEOUT_MS } from "../geth/process/orphanedGeth";
import { type NimbusHandle, spawnNimbus } from "../nimbus/nimbusProcess";

type FullStop = typeof import("./fullStop");

let fullStop: FullStop;
let calls: string[];

beforeEach(async () => {
  vi.resetModules();
  fullStop = await import("./fullStop");
  calls = [];
});

afterEach(() => {
  vi.useRealTimers();
});

function nimbusStoppedIn(ms: number): NimbusHandle {
  return {
    pid: 9,
    exited: new Promise(() => undefined),
    stop: async () => {
      calls.push("nimbus stopping");
      await new Promise((resolve) => setTimeout(resolve, ms));
      calls.push("nimbus stopped");
    },
  };
}

const stopGeth = async (): Promise<void> => {
  calls.push("geth stopped");
};

describe("stopFullNode", () => {
  it("stops Nimbus before geth", async () => {
    await fullStop.stopFullNode({ nimbus: nimbusStoppedIn(5), stopGeth });

    expect(calls).toEqual([
      "nimbus stopping",
      "nimbus stopped",
      "geth stopped",
    ]);
  });

  it("stops only geth when Nimbus never started", async () => {
    await fullStop.stopFullNode({ nimbus: null, stopGeth });

    expect(calls).toEqual(["geth stopped"]);
  });

  it("kills Nimbus after its grace period and then stops geth", async () => {
    vi.useFakeTimers();
    const root = mkdtempSync(join(tmpdir(), "cointmu-full-stop-"));
    const child = Object.assign(new EventEmitter(), {
      pid: 11,
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn((signal: string) => {
        calls.push(signal);
        if (signal === "SIGKILL") child.emit("exit", null, signal);
        return true;
      }),
    });
    const nimbus = await spawnNimbus({
      args: [],
      nodeRoot: root,
      resolveLaunch: async () => ({ binaryPath: "/bin/nimbus", env: {} }),
      spawn: () => child as unknown as ChildProcess,
      platform: "linux",
      supervisor: "/missing/node-supervisor.exe",
      onLine: () => undefined,
    });

    const stopping = fullStop.stopFullNode({ nimbus, stopGeth });
    await vi.advanceTimersByTimeAsync(NIMBUS_GRACEFUL_TIMEOUT_MS);
    await stopping;

    expect(calls).toEqual(["SIGINT", "SIGKILL", "geth stopped"]);
    rmSync(root, { recursive: true, force: true });
  });

  it("stops Nimbus before geth when quit arrives during startup", async () => {
    // Spawned, not ready yet: the start tracks it at once.
    fullStop.trackNimbus(nimbusStoppedIn(5));

    await fullStop.stopFullNodeNow(stopGeth);

    expect(calls).toEqual([
      "nimbus stopping",
      "nimbus stopped",
      "geth stopped",
    ]);
    expect(fullStop.isFullStopping()).toBe(true);
  });
});
