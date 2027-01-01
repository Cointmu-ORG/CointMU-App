import { beforeEach, describe, expect, it, vi } from "vitest";
import { NodeBlockReason } from "../../bridge/types";
import { fullStartupSteps, type FullStartupDeps } from "./fullStartup";
import { withProgress } from "./fullStartProgress";

vi.mock("electron", () => ({ app: {}, net: {} }));

let calls: string[];

beforeEach(() => {
  calls = [];
});

const progress = {
  enter: (step: string) => void calls.push(`> ${step}`),
  clear: () => void calls.push("> clear"),
};

function record<T>(name: string, value: T): () => Promise<T> {
  return async () => {
    calls.push(name);
    return value;
  };
}

/** Every step succeeds; a test overrides the one it breaks. */
function okDeps(over: Partial<FullStartupDeps> = {}): FullStartupDeps {
  return {
    stopOrphans: record("orphans", undefined),
    preflight: record("preflight", null),
    prepare: record("prepare", undefined),
    spawnGeth: record("geth", undefined),
    waitGethReady: record("geth ready", true),
    stopGeth: record("stop geth", undefined),
    guardKeys: record("guard", undefined),
    holdKeysForOrphan: record("hold for orphan", undefined),
    startNimbus: record("nimbus", {
      pid: 7,
      exited: new Promise<never>(() => undefined),
      stop: record("stop nimbus", undefined),
    }),
    waitNimbusReady: record("nimbus ready", undefined),
    onNimbusStarted: () => void calls.push("supervise"),
    block: (reason, fork) =>
      void calls.push(`block ${reason} ${fork?.name ?? "-"}`),
    isStopping: () => false,
    checkForks: async () => null,
    isNimbusDbEmpty: async () => false,
    readAgreedCheckpoint: async () => ({ kind: "too-few-gateways" }),
    openCheckpointProxy: async () => ({
      url: "http://127.0.0.1:40123",
      close: async () => undefined,
    }),
    ...over,
  };
}

async function run(deps: FullStartupDeps): Promise<void> {
  const steps = fullStartupSteps(deps);
  await steps.stopOrphan();
  await steps.prepareIpc();
  await steps.spawn();
  await steps.spawnNimbus();
}

const isNote = (call: string): boolean => call.startsWith("> ");

describe("withProgress", () => {
  it("notes each step before it runs", async () => {
    await run(withProgress(okDeps(), progress));

    expect(calls).toEqual([
      "> preparing",
      "orphans",
      "preflight",
      "prepare",
      "> starting-geth",
      "geth",
      "geth ready",
      "guard",
      "> starting-nimbus",
      "nimbus",
      "nimbus ready",
      "> syncing",
      "supervise",
    ]);
  });

  it("clears the progress on a block and passes the block on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = { waitGethReady: async () => false };
    await run(okDeps(broken));
    const plain = calls;
    calls = [];

    await run(withProgress(okDeps(broken), progress));

    expect(calls.slice(-2)).toEqual([
      "> clear",
      `block ${NodeBlockReason.FULL_START_FAILED} -`,
    ]);
    expect(calls.filter((call) => !isNote(call))).toEqual(plain);
  });

  it("passes the unsupported fork on", async () => {
    const fork = { name: "HEZE", epoch: 9, atMs: 1 };

    await run(withProgress(okDeps({ checkForks: async () => fork }), progress));

    expect(calls.at(-1)).toBe(`block ${NodeBlockReason.FORK_UNSUPPORTED} HEZE`);
  });

  it("notes nothing when only the checks run", async () => {
    const deps = withProgress(okDeps(), progress);
    await deps.preflight();
    await deps.checkForks();

    expect(calls.filter(isNote)).toEqual([]);
  });
});
