// @vitest-environment jsdom
import { act, type JSX } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ClientSyncState,
  type FullNodeProgress,
  type GethSync,
  type NimbusSync,
} from "@bridge/node-progress";
import {
  FullNodeProgressBlock,
  useFullNodeProgress,
} from "./full-node-progress.component";

/** Shows a text as its short key and values, e.g. `peers{"count":4}`. */
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: object) =>
      key.split(".").at(-1) + (values ? JSON.stringify(values) : ""),
    i18n: { language: "en" },
  }),
}));

const api = vi.hoisted(() => ({ getFullNodeProgress: vi.fn() }));
vi.mock("@/shared/api", () => api);

const GETH: GethSync = {
  state: ClientSyncState.SYNCING,
  percent: 50,
  currentBlock: 1000,
  targetBlock: 2000,
  peers: 4,
  isStalled: false,
};
const NIMBUS: NimbusSync = {
  state: ClientSyncState.SYNCING,
  percent: 75,
  slotsBehind: 1250,
  peers: 3,
  isStalled: false,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  api.getFullNodeProgress.mockReset();
});

function show(progress: FullNodeProgress): string {
  act(() => root.render(<FullNodeProgressBlock progress={progress} />));
  return container.textContent ?? "";
}

const syncing = (
  geth: Partial<GethSync> = {},
  nimbus: Partial<NimbusSync> = {},
): FullNodeProgress => ({
  step: "syncing",
  sync: { geth: { ...GETH, ...geth }, nimbus: { ...NIMBUS, ...nimbus } },
});

const bars = (): (string | null)[] =>
  [...container.querySelectorAll('[role="progressbar"]')].map((bar) =>
    bar.getAttribute("aria-valuenow"),
  );

describe("FullNodeProgressBlock", () => {
  it.each([
    [{ step: "preparing" }, "preparing"],
    [{ step: "starting-geth", isStalled: false }, "startingGeth"],
    [{ step: "starting-nimbus", isStalled: false }, "startingNimbus"],
    [{ step: "syncing", sync: null }, "checking"],
  ] as const)("shows the step %j", (progress, key) => {
    const text = show(progress);

    expect(text).toContain(key);
    expect(text).toContain("readsOnServers");
    expect(text).not.toContain("stalled");
  });

  it("says that the node is up to date, without the servers' note", () => {
    expect(show({ step: "ready" })).toBe("ready");
  });

  it("shows percent and size of a download", () => {
    const text = show({
      step: "downloading",
      download: {
        client: "nimbus",
        receivedBytes: 30_594_300,
        totalBytes: 61_188_599,
      },
      isStalled: false,
    });

    expect(text).toContain(
      'downloading{"client":"Nimbus","percent":"50","received":"30","total":"62"}',
    );
    expect(bars()).toEqual(["50"]);
  });

  it("shows geth and Nimbus together, each with its peers", () => {
    const text = show(syncing());

    expect(text).toContain(
      'gethSyncing{"percent":"50","current":"1,000","target":"2,000"}',
    );
    expect(text).toContain('peers{"count":4}');
    // The slots behind stand next to the percent, which restarts at 0.
    expect(text).toContain(
      'nimbusSyncing{"percent":"75","count":1250,"slots":"1,250"}',
    );
    expect(text).toContain('peers{"count":3}');
    expect(bars()).toEqual(["50", "75"]);
  });

  it("does not round an unfinished sync up to 100 percent", () => {
    expect(show(syncing({ percent: 99.99 }))).toContain('"percent":"99.9"');
  });

  it("leaves out an unknown peer count", () => {
    const text = show(syncing({ peers: null }, { peers: null }));

    expect(text).not.toContain("peers{");
  });

  it("shows clients that wait, are synced or cannot be read", () => {
    const idle = { percent: null, currentBlock: null, targetBlock: null };
    const waiting = show(
      syncing(
        { ...idle, state: ClientSyncState.WAITING },
        { state: ClientSyncState.SYNCED, percent: null, slotsBehind: 0 },
      ),
    );
    expect(waiting).toContain("gethWaiting");
    expect(waiting).toContain('synced{"client":"Nimbus"}');
    expect(bars()).toEqual([]);

    const unreadable = show(
      syncing({ ...idle, state: ClientSyncState.UNREADABLE }),
    );
    expect(unreadable).toContain('unreadable{"client":"geth"}');
  });

  it("says when a download or a start stands still", () => {
    const download = {
      client: "geth",
      receivedBytes: 1,
      totalBytes: 2,
    } as const;
    expect(show({ step: "downloading", download, isStalled: true })).toContain(
      "stalledDownload",
    );
    expect(show({ step: "starting-geth", isStalled: true })).toContain(
      "stalledStart",
    );
  });

  it("names the client that stands still", () => {
    const geth = show(syncing({ isStalled: true }));
    expect(geth).toContain('stalledSync{"client":"geth"}');
    expect(geth).not.toContain('stalledSync{"client":"Nimbus"}');
    expect(geth).not.toContain("stalledFewPeers");
  });

  it.each([
    [2, true],
    [3, false],
    [null, false],
  ])("with %s peers, hints at the few peers: %s", (peers, isHinted) => {
    const text = show(syncing({}, { isStalled: true, peers }));

    expect(text).toContain('stalledSync{"client":"Nimbus"}');
    expect(text.includes("stalledFewPeers")).toBe(isHinted);
  });

  it("announces the step and a stall, not every percent", () => {
    show(syncing({ isStalled: true }));

    const live = container.querySelector('[role="status"]')?.textContent;
    expect(live).toContain("syncing");
    expect(live).toContain("stalledSync");
    expect(live).not.toContain("percent");
  });
});

describe("useFullNodeProgress", () => {
  function Probe({ isFull }: { isFull: boolean }): JSX.Element {
    return <p>{useFullNodeProgress(isFull)?.step ?? "none"}</p>;
  }
  const renderProbe = (isFull: boolean): Promise<void> =>
    act(async () => root.render(<Probe isFull={isFull} />));
  const wait = (ms: number): Promise<void> =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  it("does not ask in light mode", async () => {
    await renderProbe(false);
    await wait(10_000);

    expect(api.getFullNodeProgress).not.toHaveBeenCalled();
    expect(container.textContent).toBe("none");
  });

  it("asks at once and every 2 s in full mode, until it unmounts", async () => {
    api.getFullNodeProgress.mockResolvedValueOnce({ step: "preparing" });
    api.getFullNodeProgress.mockResolvedValue({ step: "ready" });
    await renderProbe(true);
    expect(container.textContent).toBe("preparing");

    await wait(2_000);
    expect(container.textContent).toBe("ready");
    expect(api.getFullNodeProgress).toHaveBeenCalledTimes(2);

    act(() => root.render(null));
    await wait(10_000);
    expect(api.getFullNodeProgress).toHaveBeenCalledTimes(2);
  });

  it("forgets the progress when full mode ends", async () => {
    api.getFullNodeProgress.mockResolvedValueOnce({ step: "ready" });
    await renderProbe(true);
    await renderProbe(false);
    expect(container.textContent).toBe("none");

    api.getFullNodeProgress.mockReturnValue(new Promise(() => undefined));
    await renderProbe(true);
    expect(container.textContent).toBe("none");
  });

  it("keeps the last progress when one read fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    api.getFullNodeProgress.mockResolvedValueOnce({ step: "preparing" });
    api.getFullNodeProgress.mockRejectedValue(new Error("ipc"));
    await renderProbe(true);
    await wait(2_000);

    expect(api.getFullNodeProgress).toHaveBeenCalledTimes(2);
    expect(container.textContent).toBe("preparing");
  });
});

describe("the texts", () => {
  it("give the slots behind next to Nimbus's percent", async () => {
    const { default: en } = await import("../../../locales/en/settings.json");
    const texts = (
      en.networkSettings.nodeMode as unknown as Record<string, object>
    ).progress;

    expect(texts).toMatchObject({
      nimbusSyncing_other: expect.stringContaining("{{slots}}"),
      nimbusSyncing_one: expect.stringContaining("{{percent}}"),
    });
  });
});
