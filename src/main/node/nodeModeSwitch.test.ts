import { describe, expect, it, vi } from "vitest";
import {
  NodeBlockReason,
  NodeMode,
  SwitchRefusal,
  type FullModeAvailability,
} from "../../bridge/types";
import {
  createNodeModeSwitcher,
  FULL_START_STOPPED,
  type FullStartOutcome,
  type SwitchDeps,
} from "./nodeModeSwitch";

const ENOUGH: FullModeAvailability = {
  resources: {
    isEnough: true,
    freeDiskBytes: 0,
    totalRamBytes: 0,
    shortfall: [],
  },
  refusal: null,
};

interface Harness {
  readonly deps: SwitchDeps;
  readonly calls: string[];
  readonly stored: NodeMode[];
  mode: NodeMode;
  finishStart: (reason: FullStartOutcome) => void;
}

function harness(overrides: Partial<SwitchDeps> = {}): Harness {
  const h: Harness = {
    calls: [],
    stored: [],
    mode: NodeMode.LIGHT,
    finishStart: () => undefined,
    deps: undefined as unknown as SwitchDeps,
  };
  const deps: SwitchDeps = {
    getMode: () => h.mode,
    setMode: (mode) => {
      h.mode = mode;
      h.calls.push(`mode ${mode}`);
    },
    storeMode: (mode) => {
      h.stored.push(mode);
    },
    checkAvailability: async () => ENOUGH,
    askDownload: async () => true,
    startFull: () =>
      new Promise((resolve) => {
        h.calls.push("start");
        h.finishStart = resolve;
      }),
    stopFull: async () => {
      h.calls.push("stop");
    },
    isValidatorRunning: async () => false,
    onFullReady: () => h.calls.push("local source on"),
    onLight: () => h.calls.push("gateways only"),
    ...overrides,
  };
  return Object.assign(h, { deps });
}

describe("switch light to full", () => {
  it("starts the stack and keeps reads on the gateways", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);

    const result = await switcher.switchTo({ target: NodeMode.FULL });

    expect(result).toEqual({ ok: true });
    await vi.waitFor(() => expect(h.calls).toContain("start"));
    expect(h.mode).toBe(NodeMode.FULL);
    expect(h.calls).not.toContain("local source on");
    expect(h.stored).toEqual([]);
  });

  it("stores full and lets the local node in once the stack is ready", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);
    await switcher.switchTo({ target: NodeMode.FULL });
    await vi.waitFor(() => expect(h.calls).toContain("start"));

    h.finishStart(null);

    await vi.waitFor(() => expect(h.stored).toEqual([NodeMode.FULL]));
    expect(h.calls).toContain("local source on");
  });

  it("a failed start leaves light mode and stores light", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);
    await switcher.switchTo({ target: NodeMode.FULL });
    await vi.waitFor(() => expect(h.calls).toContain("start"));

    h.finishStart(NodeBlockReason.FULL_START_FAILED);

    await vi.waitFor(() => expect(h.mode).toBe(NodeMode.LIGHT));
    expect(h.stored).toEqual([NodeMode.LIGHT]);
    expect(h.calls).toContain("gateways only");
    expect(h.calls).not.toContain("local source on");
  });

  it("a start that a quit ended stores nothing and keeps the local node out", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);
    await switcher.switchTo({ target: NodeMode.FULL });
    await vi.waitFor(() => expect(h.calls).toContain("start"));

    h.finishStart(FULL_START_STOPPED);
    // A macrotask lets the settled start run all its steps first.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(h.stored).toEqual([]);
    expect(h.calls).not.toContain("local source on");
    expect(h.calls).not.toContain("gateways only");
  });

  it("a start that throws leaves light mode and stores light", async () => {
    const h = harness({
      startFull: async () => {
        throw new Error("spawn EACCES");
      },
    });
    const switcher = createNodeModeSwitcher(h.deps);

    await switcher.switchTo({ target: NodeMode.FULL });

    await vi.waitFor(() => expect(h.stored).toEqual([NodeMode.LIGHT]));
    expect(h.mode).toBe(NodeMode.LIGHT);
  });

  it("a declined download stays in light mode", async () => {
    const h = harness({ askDownload: async () => false });
    const switcher = createNodeModeSwitcher(h.deps);

    const result = await switcher.switchTo({ target: NodeMode.FULL });

    expect(result).toEqual({
      ok: false,
      reason: SwitchRefusal.DOWNLOAD_DECLINED,
    });
    expect(h.mode).toBe(NodeMode.LIGHT);
    expect(h.calls).not.toContain("start");
  });

  it("refuses with the availability reason and its fork, before any download", async () => {
    const fork = { name: "HEZE", epoch: 9, atMs: 1 };
    const askDownload = vi.fn(async () => true);
    const h = harness({
      askDownload,
      checkAvailability: async () => ({
        ...ENOUGH,
        refusal: { reason: NodeBlockReason.FORK_UNSUPPORTED, fork },
      }),
    });
    const switcher = createNodeModeSwitcher(h.deps);

    const result = await switcher.switchTo({ target: NodeMode.FULL });

    expect(result).toEqual({
      ok: false,
      reason: NodeBlockReason.FORK_UNSUPPORTED,
      fork,
    });
    expect(askDownload).not.toHaveBeenCalled();
    expect(h.mode).toBe(NodeMode.LIGHT);
  });

  it("refuses LOW_RESOURCES below the disk or RAM minimum", async () => {
    const h = harness({
      checkAvailability: async () => ({
        ...ENOUGH,
        resources: {
          ...ENOUGH.resources,
          isEnough: false,
          shortfall: ["disk"],
        },
      }),
    });
    const switcher = createNodeModeSwitcher(h.deps);

    const result = await switcher.switchTo({ target: NodeMode.FULL });

    expect(result).toEqual({ ok: false, reason: SwitchRefusal.LOW_RESOURCES });
    expect(h.calls).not.toContain("start");
  });

  it("a start that ends after the user went back to light changes nothing", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);
    await switcher.switchTo({ target: NodeMode.FULL });
    await vi.waitFor(() => expect(h.calls).toContain("start"));
    await switcher.switchTo({ target: NodeMode.LIGHT });

    h.finishStart(null);
    await vi.waitFor(() => expect(h.calls).toContain("stop"));

    expect(h.mode).toBe(NodeMode.LIGHT);
    expect(h.stored).toEqual([NodeMode.LIGHT]);
    expect(h.calls).not.toContain("local source on");
  });

  it("back to full after leaving a start runs a new start once the old one ends", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);
    await switcher.switchTo({ target: NodeMode.FULL });
    await vi.waitFor(() => expect(h.calls).toContain("start"));
    await switcher.switchTo({ target: NodeMode.LIGHT });
    await switcher.switchTo({ target: NodeMode.FULL });

    h.finishStart(null);
    await vi.waitFor(() =>
      expect(h.calls.filter((call) => call === "start")).toHaveLength(2),
    );
    h.finishStart(null);

    await vi.waitFor(() => expect(h.stored.at(-1)).toBe(NodeMode.FULL));
    expect(h.mode).toBe(NodeMode.FULL);
  });

  it("a start still waiting when the user goes light again never runs", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);
    await switcher.switchTo({ target: NodeMode.FULL });
    await vi.waitFor(() => expect(h.calls).toContain("start"));
    await switcher.switchTo({ target: NodeMode.LIGHT });
    await switcher.switchTo({ target: NodeMode.FULL });
    await switcher.switchTo({ target: NodeMode.LIGHT });

    h.finishStart(null);
    await new Promise((resolve) => setImmediate(resolve));

    expect(h.calls.filter((call) => call === "start")).toHaveLength(1);
    expect(h.mode).toBe(NodeMode.LIGHT);
    expect(h.stored.at(-1)).toBe(NodeMode.LIGHT);
  });

  it("starts one stack when the user asks twice", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);

    await Promise.all([
      switcher.switchTo({ target: NodeMode.FULL }),
      switcher.switchTo({ target: NodeMode.FULL }),
    ]);

    await vi.waitFor(() => expect(h.calls).toContain("start"));
    expect(h.calls.filter((call) => call === "start")).toHaveLength(1);
  });
});

describe("switch full to light", () => {
  it("asks for confirmation when a validator runs", async () => {
    const h = harness({ isValidatorRunning: async () => true });
    h.mode = NodeMode.FULL;
    const switcher = createNodeModeSwitcher(h.deps);

    const result = await switcher.switchTo({ target: NodeMode.LIGHT });

    expect(result).toEqual({
      ok: false,
      reason: SwitchRefusal.NEEDS_CONFIRMATION,
    });
    expect(h.mode).toBe(NodeMode.FULL);
    expect(h.calls).not.toContain("stop");
  });

  it("switches once the user confirmed, with a validator running", async () => {
    const h = harness({ isValidatorRunning: async () => true });
    h.mode = NodeMode.FULL;
    const switcher = createNodeModeSwitcher(h.deps);

    const result = await switcher.switchTo({
      target: NodeMode.LIGHT,
      isConfirmed: true,
    });

    expect(result).toEqual({ ok: true });
    expect(h.mode).toBe(NodeMode.LIGHT);
  });

  it("without a validator switches at once and stops the stack in the background", async () => {
    let finishStop: () => void = () => undefined;
    const h = harness({
      stopFull: () =>
        new Promise<void>((resolve) => {
          finishStop = resolve;
        }),
    });
    h.mode = NodeMode.FULL;
    const switcher = createNodeModeSwitcher(h.deps);

    const result = await switcher.switchTo({ target: NodeMode.LIGHT });

    expect(result).toEqual({ ok: true });
    expect(h.mode).toBe(NodeMode.LIGHT);
    expect(h.stored).toEqual([NodeMode.LIGHT]);
    expect(h.calls).not.toContain("gateways only");
    finishStop();
    await vi.waitFor(() => expect(h.calls).toContain("gateways only"));
  });

  it("stores light when the runtime is already light", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);

    const result = await switcher.switchTo({ target: NodeMode.LIGHT });

    expect(result).toEqual({ ok: true });
    expect(h.stored).toEqual([NodeMode.LIGHT]);
    expect(h.calls).not.toContain("stop");
  });
});

describe("full start at launch or on Retry (R19)", () => {
  it("a launch-time failure keeps full stored and runs light", async () => {
    const h = harness({
      startFull: async () => NodeBlockReason.OFF_CAMPUS_NO_GATEWAY,
    });
    h.mode = NodeMode.FULL;
    const switcher = createNodeModeSwitcher(h.deps);

    await switcher.startKeepingStoredMode(h.deps.startFull);

    expect(h.mode).toBe(NodeMode.LIGHT);
    expect(h.stored).toEqual([]);
    expect(h.calls).toContain("gateways only");
  });

  it("a switch while a Retry starts the stack starts no second one", async () => {
    const h = harness();
    const switcher = createNodeModeSwitcher(h.deps);
    void switcher.startKeepingStoredMode(h.deps.startFull);

    const result = await switcher.switchTo({ target: NodeMode.FULL });

    expect(result).toEqual({ ok: true });
    expect(h.calls.filter((call) => call === "start")).toHaveLength(1);
  });

  it("going light while a launch start runs does not wait for it", async () => {
    const h = harness();
    h.mode = NodeMode.FULL;
    const switcher = createNodeModeSwitcher(h.deps);
    void switcher.startKeepingStoredMode(h.deps.startFull);

    const result = await switcher.switchTo({ target: NodeMode.LIGHT });

    expect(result).toEqual({ ok: true });
    expect(h.calls).toContain("stop");
  });

  it("a Retry that succeeds runs full and stores it", async () => {
    const h = harness({ startFull: async () => null });
    const switcher = createNodeModeSwitcher(h.deps);

    await switcher.startKeepingStoredMode(h.deps.startFull);

    expect(h.mode).toBe(NodeMode.FULL);
    expect(h.stored).toEqual([NodeMode.FULL]);
    expect(h.calls).toContain("local source on");
  });
});
