import { beforeEach, describe, expect, it, vi } from "vitest";
import { NodeBlockReason } from "../../bridge/types";
import type { RoutedEndpoint } from "../network/gatewayHttp";
import type { NimbusCheckpoint } from "../nimbus/nimbusArgs";
import type { NimbusHandle } from "../nimbus/nimbusProcess";
import type { FullStartupDeps } from "./fullStartup";

type NodeStartup = typeof import("../geth/process/nodeStartup");
type FullStartup = typeof import("./fullStartup");

let startup: NodeStartup;
let full: FullStartup;
let calls: string[];

beforeEach(async () => {
  vi.resetModules();
  startup = await import("../geth/process/nodeStartup");
  full = await import("./fullStartup");
  calls = [];
});

/** A Nimbus that keeps running; its stop is recorded. */
function runningNimbus(): NimbusHandle {
  return {
    pid: 7,
    exited: new Promise(() => undefined),
    stop: async () => {
      calls.push("stop nimbus");
    },
  };
}

function record<T>(name: string, value: T): () => Promise<T> {
  return async () => {
    calls.push(name);
    return value;
  };
}

/** Every step succeeds; a test overrides the one it breaks. */
function okDeps(over: Partial<FullStartupDeps> = {}): FullStartupDeps {
  const nimbus = runningNimbus();
  return {
    stopOrphans: record("orphans", undefined),
    preflight: record("preflight", null),
    prepare: record("prepare", undefined),
    spawnGeth: record("geth", undefined),
    waitGethReady: record("geth ready", true),
    stopGeth: record("stop geth", undefined),
    guardKeys: record("guard", undefined),
    holdKeysForOrphan: record("hold for orphan", undefined),
    startNimbus: record("nimbus", nimbus),
    waitNimbusReady: record("nimbus ready", undefined),
    onNimbusStarted: () => calls.push("supervise"),
    block: (reason) => calls.push(`block ${reason}`),
    isStopping: () => false,
    checkForks: async () => null,
    isNimbusDbEmpty: async () => false,
    readAgreedCheckpoint: async () => ({ kind: "too-few-gateways" }),
    openCheckpointProxy: async () => ({
      url: PROXY_URL,
      close: async () => undefined,
    }),
    ...over,
  };
}

const PROXY_URL = "http://127.0.0.1:40123";
const ROOT = `0x${"ab".repeat(32)}`;
const GATEWAY: RoutedEndpoint = {
  id: "a",
  rpcUrl: "https://a.test:8545",
  beaconUrl: "https://a.test:5052",
  fetch: async () => new Response(null),
};

/** An empty database, two agreeing gateways and a proxy that records. */
function checkpointDeps(over: Partial<FullStartupDeps> = {}) {
  const seen: { checkpoint: NimbusCheckpoint | null | undefined } = {
    checkpoint: undefined,
  };
  const deps = okDeps({
    isNimbusDbEmpty: async () => true,
    readAgreedCheckpoint: async () => ({
      kind: "agreed",
      epoch: 12,
      blockRoot: ROOT,
      gateway: GATEWAY,
    }),
    openCheckpointProxy: async (gateway) => {
      calls.push(`proxy open ${gateway.id}`);
      return {
        url: PROXY_URL,
        close: async () => {
          calls.push("proxy close");
        },
      };
    },
    startNimbus: async (checkpoint) => {
      seen.checkpoint = checkpoint;
      calls.push("nimbus");
      return runningNimbus();
    },
    ...over,
  });
  return { deps, seen };
}

async function run(deps: FullStartupDeps): Promise<void> {
  await startup.runNodeStartup(full.fullStartupSteps(deps));
  calls.push("gate");
}

describe("fullStartupSteps", () => {
  it("runs orphans, prepare, geth, geth ready, guard, Nimbus, Nimbus ready, then opens the gate", async () => {
    await run(okDeps());

    expect(calls).toEqual([
      "orphans",
      "preflight",
      "prepare",
      "geth",
      "geth ready",
      "guard",
      "nimbus",
      "nimbus ready",
      "supervise",
      "gate",
    ]);
    expect(startup.isStartupInProgress()).toBe(false);
  });

  it("does not spawn anything when the Nimbus orphan survives the kill", async () => {
    const stopOrphans = async (): Promise<void> => {
      calls.push("orphans");
      throw new Error("nimbus 4242 still running");
    };

    await run(okDeps({ stopOrphans }));

    expect(calls).toEqual([
      "orphans",
      "hold for orphan",
      `block ${NodeBlockReason.FULL_START_FAILED}`,
      "gate",
    ]);
  });

  it("still refuses when the keys cannot be held after a surviving orphan", async () => {
    const stopOrphans = (): Promise<void> =>
      Promise.reject(new Error("nimbus 4242 still running"));
    const holdKeysForOrphan = (): Promise<void> =>
      Promise.reject(new Error("EBUSY"));
    const error = vi.spyOn(console, "error").mockReturnValue();

    await run(okDeps({ stopOrphans, holdKeysForOrphan }));

    expect(calls).toEqual([
      `block ${NodeBlockReason.FULL_START_FAILED}`,
      "gate",
    ]);
    error.mockRestore();
  });

  it("does not spawn Nimbus when geth is not ready, and stops geth", async () => {
    await run(okDeps({ waitGethReady: record("geth ready", false) }));

    expect(calls).toEqual([
      "orphans",
      "preflight",
      "prepare",
      "geth",
      "geth ready",
      "stop geth",
      `block ${NodeBlockReason.FULL_START_FAILED}`,
      "gate",
    ]);
  });

  it("stops geth when Nimbus is not ready in time", async () => {
    const waitNimbusReady = async (): Promise<void> => {
      calls.push("nimbus ready");
      throw new Error("not healthy within 120000 ms");
    };

    await run(okDeps({ waitNimbusReady }));

    expect(calls.slice(-5)).toEqual([
      "nimbus ready",
      "stop nimbus",
      "stop geth",
      `block ${NodeBlockReason.FULL_START_FAILED}`,
      "gate",
    ]);
  });

  it("stops geth when Nimbus exits before it is ready", async () => {
    const exiting: NimbusHandle = {
      pid: 8,
      exited: Promise.resolve(1),
      stop: async () => {
        calls.push("stop nimbus");
      },
    };
    const waitNimbusReady = (): Promise<void> => new Promise(() => undefined);

    await run(
      okDeps({ startNimbus: record("nimbus", exiting), waitNimbusReady }),
    );

    expect(calls.slice(-4)).toEqual([
      "stop nimbus",
      "stop geth",
      `block ${NodeBlockReason.FULL_START_FAILED}`,
      "gate",
    ]);
  });

  it("starts no Nimbus when a key cannot be moved to hold", async () => {
    const guardKeys = (): Promise<void> =>
      Promise.reject(new Error("hold is read-only"));

    await run(okDeps({ guardKeys }));

    expect(calls).not.toContain("nimbus");
    expect(calls.slice(-3)).toEqual([
      "stop geth",
      `block ${NodeBlockReason.FULL_START_FAILED}`,
      "gate",
    ]);
  });

  it("opens the gate when the preflight refuses, and reports the block reason", async () => {
    await run(
      okDeps({
        preflight: record("preflight", NodeBlockReason.NO_BOOTSTRAP_ENRS),
      }),
    );

    expect(calls).toEqual([
      "orphans",
      "preflight",
      `block ${NodeBlockReason.NO_BOOTSTRAP_ENRS}`,
      "gate",
    ]);
  });

  it("refuses FORK_UNSUPPORTED with the fork before the checkpoint and the download", async () => {
    const fork = { name: "HEZE", epoch: 4096, atMs: 1_800_000_000_000 };
    const readAgreedCheckpoint = vi.fn(async () => ({
      kind: "mismatch" as const,
    }));
    const blocked: unknown[] = [];

    await run(
      okDeps({
        checkForks: record("forks", fork),
        isNimbusDbEmpty: async () => true,
        readAgreedCheckpoint,
        block: (reason, found) => {
          calls.push(`block ${reason}`);
          blocked.push(found);
        },
      }),
    );

    expect(calls).toEqual([
      "orphans",
      "preflight",
      "forks",
      `block ${NodeBlockReason.FORK_UNSUPPORTED}`,
      "gate",
    ]);
    expect(blocked).toEqual([fork]);
    expect(readAgreedCheckpoint).not.toHaveBeenCalled();
  });

  it("does not start Nimbus once a full stop has begun", async () => {
    await run(okDeps({ isStopping: () => true }));

    expect(calls).not.toContain("nimbus");
    expect(calls.at(-1)).toBe("gate");
  });

  it("spawns no geth once a stop began during the prepare step", async () => {
    let isStopped = false;

    await run(
      okDeps({
        prepare: async () => {
          isStopped = true;
        },
        isStopping: () => isStopped,
      }),
    );

    expect(calls).not.toContain("geth");
    expect(calls.some((call) => call.startsWith("block"))).toBe(false);
  });

  it("stops geth without a block when the stop came while geth started", async () => {
    let isStopped = false;

    await run(
      okDeps({
        waitGethReady: async () => {
          isStopped = true;
          return false;
        },
        isStopping: () => isStopped,
      }),
    );

    expect(calls).toContain("stop geth");
    expect(calls.some((call) => call.startsWith("block"))).toBe(false);
  });

  it("stops a geth that became ready after a stop began", async () => {
    let isStopped = false;

    await run(
      okDeps({
        waitGethReady: async () => {
          isStopped = true;
          return true;
        },
        isStopping: () => isStopped,
      }),
    );

    expect(calls).toContain("stop geth");
    expect(calls).not.toContain("guard");
  });

  it("stops geth when the binary of Nimbus fails its check", async () => {
    await run(okDeps({ startNimbus: record("nimbus", null) }));

    expect(calls.slice(-3)).toEqual([
      "stop geth",
      `block ${NodeBlockReason.FULL_START_FAILED}`,
      "gate",
    ]);
  });
});

describe("fullStartupSteps checkpoint", () => {
  it("checkpoint-syncs Nimbus through the proxy on an empty database", async () => {
    const { deps, seen } = checkpointDeps();

    await run(deps);

    expect(seen.checkpoint).toEqual({ url: PROXY_URL, blockRoot: ROOT });
    expect(calls.slice(-6)).toEqual([
      "proxy open a",
      "nimbus",
      "nimbus ready",
      "proxy close",
      "supervise",
      "gate",
    ]);
  });

  it("closes the proxy when Nimbus is not ready", async () => {
    const waitNimbusReady = async (): Promise<void> => {
      throw new Error("not healthy");
    };
    const { deps } = checkpointDeps({ waitNimbusReady });

    await run(deps);

    expect(calls).toContain("proxy close");
    expect(calls.at(-2)).toBe(`block ${NodeBlockReason.FULL_START_FAILED}`);
  });

  it("refuses OFF_CAMPUS_NO_GATEWAY on an empty database with too few gateways", async () => {
    const { deps } = checkpointDeps({
      readAgreedCheckpoint: async () => ({ kind: "too-few-gateways" }),
    });

    await run(deps);

    expect(calls).toEqual([
      "orphans",
      "preflight",
      `block ${NodeBlockReason.OFF_CAMPUS_NO_GATEWAY}`,
      "gate",
    ]);
  });

  it("refuses CHECKPOINT_MISMATCH on a mismatch", async () => {
    const { deps } = checkpointDeps({
      readAgreedCheckpoint: async () => ({ kind: "mismatch" }),
    });

    await run(deps);

    expect(calls).toEqual([
      "orphans",
      "preflight",
      `block ${NodeBlockReason.CHECKPOINT_MISMATCH}`,
      "gate",
    ]);
  });

  // R15: without a bootstrap Nimbus would sync from genesis, so nothing spawns.
  it("refuses FULL_START_FAILED when no gateway serves the light-client bootstrap", async () => {
    const { deps } = checkpointDeps({
      readAgreedCheckpoint: async () => ({ kind: "no-bootstrap" }),
    });

    await run(deps);

    expect(calls).toEqual([
      "orphans",
      "preflight",
      `block ${NodeBlockReason.FULL_START_FAILED}`,
      "gate",
    ]);
  });

  it("starts without a checkpoint when the database is not empty and no gateway answers", async () => {
    const readAgreedCheckpoint = vi.fn(async () => ({
      kind: "too-few-gateways" as const,
    }));
    const { deps, seen } = checkpointDeps({
      isNimbusDbEmpty: async () => false,
      readAgreedCheckpoint,
    });

    await run(deps);

    expect(seen.checkpoint).toBeNull();
    expect(readAgreedCheckpoint).not.toHaveBeenCalled();
    expect(calls).not.toContain("proxy open a");
    expect(calls.at(-2)).toBe("supervise");
  });

  it("blocks FULL_START_FAILED when the preflight throws, and opens the gate", async () => {
    await run(
      okDeps({
        preflight: async () => {
          throw new Error("boot_enr.yaml: ENOENT");
        },
      }),
    );

    expect(calls).toEqual([
      "orphans",
      `block ${NodeBlockReason.FULL_START_FAILED}`,
      "gate",
    ]);
  });
});

describe("checkFullStart", () => {
  it("is ready with the agreed checkpoint on an empty database", async () => {
    const { deps } = checkpointDeps();

    const check = await full.checkFullStart(deps);

    expect(check).toEqual({
      kind: "ready",
      agreed: { kind: "agreed", epoch: 12, blockRoot: ROOT, gateway: GATEWAY },
    });
  });

  it("is ready without a checkpoint on an existing database", async () => {
    expect(await full.checkFullStart(okDeps())).toEqual({
      kind: "ready",
      agreed: null,
    });
  });

  it("refuses with the preflight reason first", async () => {
    const check = await full.checkFullStart(
      okDeps({ preflight: async () => NodeBlockReason.CHAIN_CONFIG_PENDING }),
    );

    expect(check).toEqual({
      kind: "refused",
      refusal: { reason: NodeBlockReason.CHAIN_CONFIG_PENDING },
    });
  });

  it("refuses FORK_UNSUPPORTED with the fork", async () => {
    const fork = { name: "HEZE", epoch: 4096, atMs: 1 };

    const check = await full.checkFullStart(
      okDeps({ checkForks: async () => fork }),
    );

    expect(check).toEqual({
      kind: "refused",
      refusal: { reason: NodeBlockReason.FORK_UNSUPPORTED, fork },
    });
  });

  it("refuses OFF_CAMPUS_NO_GATEWAY on an empty database with too few gateways", async () => {
    const check = await full.checkFullStart(
      okDeps({ isNimbusDbEmpty: async () => true }),
    );

    expect(check).toEqual({
      kind: "refused",
      refusal: { reason: NodeBlockReason.OFF_CAMPUS_NO_GATEWAY },
    });
  });
});
