// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExplorerIndexPhase } from "@bridge/types";
import type { MinerDistribution as MinerDistributionModel } from "@/entities/miner";
import { PAUSED_RECHECK_MS } from "../lib/index-paused.hook";
import { MinerDistribution } from "./miner-distribution.component";
import { MinerIndexNotice } from "./miner-index-notice.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PAUSED_KEY = "explorer:indexPaused";
const EMPTY_KEY = "explorer:dataTabs.awaitingActivity";
let root: Root;
let container: HTMLDivElement;

function stubExplorer(phase: string): void {
  window.api = {
    explorer: {
      getMinerDistribution: vi.fn().mockResolvedValue(null),
      getIndexStatus: vi.fn().mockResolvedValue({
        phase,
        lowestBlock: null,
        highestBlock: null,
        nodeHead: null,
        percent: 0,
      }),
    },
  } as never;
}

async function mount(): Promise<string> {
  await act(async () => {
    root.render(<MinerDistribution activeWalletAddress={null} />);
  });
  return container.textContent ?? "";
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("MinerDistribution while the index is paused", () => {
  it("says the local explorer starts once connected, not the empty state", async () => {
    stubExplorer(ExplorerIndexPhase.PAUSED);

    const text = await mount();

    expect(text).toContain(PAUSED_KEY);
    expect(text).not.toContain(EMPTY_KEY);
  });

  it("shows no such message while the index runs", async () => {
    stubExplorer(ExplorerIndexPhase.INDEXING);

    expect(await mount()).not.toContain(PAUSED_KEY);
  });

  it("drops the message once the index starts mid-run", async () => {
    vi.useFakeTimers();
    stubExplorer(ExplorerIndexPhase.PAUSED);
    expect(await mount()).toContain(PAUSED_KEY);

    stubExplorer(ExplorerIndexPhase.INDEXING);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAUSED_RECHECK_MS);
    });

    expect(container.textContent).not.toContain(PAUSED_KEY);
    vi.useRealTimers();
  });
});

describe("MinerIndexNotice when indexing stopped", () => {
  const distribution = (phase: ExplorerIndexPhase): MinerDistributionModel =>
    ({
      isComplete: false,
      progress: {
        phase,
        lowestBlock: 10,
        highestBlock: 20,
        nodeHead: 30,
        percent: 40,
      },
    }) as unknown as MinerDistributionModel;

  it.each([
    [ExplorerIndexPhase.NEWER_INDEX, "explorer:minerDistribution.newerIndex"],
    [
      ExplorerIndexPhase.MIGRATION_FAILED,
      "explorer:minerDistribution.migrationFailed",
    ],
    [
      ExplorerIndexPhase.SOURCE_MISMATCH,
      "explorer:minerDistribution.sourceMismatch",
    ],
  ])("says why for %s, with no progress bar", async (phase, key) => {
    await act(async () => {
      root.render(<MinerIndexNotice distribution={distribution(phase)} />);
    });

    expect(container.querySelector('[role="status"]')?.textContent).toBe(key);
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  });
});
