import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KEY_STATES_KEY,
  readClearEpochs,
  readLastRunEndMs,
  writeClearEpochs,
} from "../validatorKeys/keyRecord";
import { DOPPELGANGER_EXIT_CODE } from "./nimbusExit";
import {
  FIXTURE_PUBKEY,
  fakeNimbusExiting,
  writeFixtureKey,
} from "./nimbusExit.fixtures";
import { type NimbusHandle, spawnNimbus } from "./nimbusProcess";
import {
  type NimbusSupervisionDeps,
  superviseNimbus,
} from "./nimbusSupervision";

const CRASH = 1;
const READ_ONLY_DIR = 0o500;
const OWNER_ONLY_DIR = 0o700;

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cointmu-supervise-"));
  mkdirSync(join(root, "hold"));
});

afterEach(() => {
  chmodSync(join(root, "hold"), OWNER_ONLY_DIR);
  rmSync(root, { recursive: true, force: true });
});

function exitingHandle(code: number | null): NimbusHandle {
  return { pid: 1, exited: Promise.resolve(code), stop: async () => undefined };
}

/** A Nimbus that never exits on its own, so supervision ends there. */
const RUNNING: NimbusHandle = {
  pid: 2,
  exited: new Promise(() => undefined),
  stop: async () => undefined,
};

function memoryStore() {
  const data = new Map<string, unknown>();
  return {
    data,
    get: (key: string) => data.get(key),
    set: (key: string, value: unknown) => data.set(key, value),
  };
}

function deps(over: Partial<NimbusSupervisionDeps>): NimbusSupervisionDeps {
  return {
    first: exitingHandle(CRASH),
    nodeRoot: root,
    start: vi.fn(async () => RUNNING),
    rescanPorts: vi.fn(async () => undefined),
    store: memoryStore(),
    sleep: vi.fn(async () => undefined),
    now: () => 0,
    isStopping: () => false,
    onHandle: vi.fn(),
    onGiveUp: vi.fn(),
    ...over,
  };
}

describe("superviseNimbus", () => {
  it("rescans the ports before each restart", async () => {
    const calls: string[] = [];
    const d = deps({
      rescanPorts: vi.fn(async () => {
        calls.push("rescan");
      }),
      start: vi.fn(async () => {
        calls.push("start");
        return RUNNING;
      }),
    });

    superviseNimbus(d);

    await vi.waitFor(() => expect(d.onHandle).toHaveBeenCalledWith(RUNNING));
    expect(calls).toEqual(["rescan", "start"]);
    expect(d.sleep).toHaveBeenCalledWith(5_000);
  });

  it("marks each moved key blocked", async () => {
    writeFixtureKey(join(root, "nimbus"));
    const store = memoryStore();
    const d = deps({ first: exitingHandle(DOPPELGANGER_EXIT_CODE), store });

    superviseNimbus(d);

    await vi.waitFor(() => expect(d.onHandle).toHaveBeenCalled());
    expect(store.data.get(KEY_STATES_KEY)).toEqual({
      [FIXTURE_PUBKEY]: "blocked",
    });
    expect(readdirSync(join(root, "nimbus", "validators"))).toEqual([]);
    expect(d.sleep).not.toHaveBeenCalled();
  });

  it("records the exit as the key's last run and forgets its clear epochs", async () => {
    writeFixtureKey(join(root, "nimbus"));
    const store = memoryStore();
    writeClearEpochs(store, FIXTURE_PUBKEY, [7, 8, 9]);
    const d = deps({
      first: exitingHandle(DOPPELGANGER_EXIT_CODE),
      store,
      now: () => 4321,
    });

    superviseNimbus(d);

    await vi.waitFor(() => expect(d.onHandle).toHaveBeenCalled());
    expect(readLastRunEndMs(store, FIXTURE_PUBKEY)).toBe(4321);
    expect(readClearEpochs(store, FIXTURE_PUBKEY)).toEqual([]);
  });

  it.runIf(process.platform !== "win32")(
    "does not restart Nimbus when a key cannot be moved to hold",
    async () => {
      writeFixtureKey(join(root, "nimbus"));
      chmodSync(join(root, "hold"), READ_ONLY_DIR);
      const d = deps({ first: exitingHandle(DOPPELGANGER_EXIT_CODE) });

      superviseNimbus(d);

      await vi.waitFor(() => expect(d.onGiveUp).toHaveBeenCalled());
      expect(d.start).not.toHaveBeenCalled();
      expect(
        existsSync(join(root, "nimbus", "validators", FIXTURE_PUBKEY)),
      ).toBe(true);
    },
  );

  it("gives up after the 4th exit and never starts a 4th restart", async () => {
    const d = deps({ start: vi.fn(async () => exitingHandle(CRASH)) });

    superviseNimbus(d);

    await vi.waitFor(() => expect(d.onGiveUp).toHaveBeenCalled());
    expect(d.start).toHaveBeenCalledTimes(3);
  });

  it("does not restart after an intentional stop", async () => {
    const d = deps({ isStopping: () => true });

    superviseNimbus(d);
    await new Promise((resolve) => setImmediate(resolve));

    expect(d.start).not.toHaveBeenCalled();
    expect(d.onGiveUp).not.toHaveBeenCalled();
  });

  it("stops a Nimbus whose restart ends after a stop began", async () => {
    let isStopped = false;
    const late = { ...RUNNING, stop: vi.fn(async () => undefined) };
    const d = deps({
      isStopping: () => isStopped,
      start: vi.fn(async () => {
        isStopped = true;
        return late;
      }),
    });

    superviseNimbus(d);

    await vi.waitFor(() => expect(late.stop).toHaveBeenCalled());
    expect(d.onHandle).not.toHaveBeenCalled();
  });

  it("holds the key after a real process exits 129", async () => {
    writeFixtureKey(join(root, "nimbus"));
    const fake = fakeNimbusExiting(DOPPELGANGER_EXIT_CODE);
    const first = await spawnNimbus({
      args: fake.args,
      nodeRoot: root,
      resolveLaunch: async () => ({ binaryPath: fake.binaryPath, env: {} }),
      spawn,
      platform: process.platform,
      supervisor: join(root, "no-supervisor.exe"),
      onLine: () => undefined,
    });
    const d = deps({ first: first ?? RUNNING });

    superviseNimbus(d);

    await vi.waitFor(() => expect(d.onHandle).toHaveBeenCalled());
    expect(readdirSync(join(root, "hold"))).toHaveLength(1);
  });
});
