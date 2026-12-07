// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExplorerIndexPhase } from "@bridge/types";
import { MinerDistribution } from "./miner-distribution.component";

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
  it("says the local explorer comes in an update, not the empty state", async () => {
    stubExplorer(ExplorerIndexPhase.PAUSED);

    const text = await mount();

    expect(text).toContain(PAUSED_KEY);
    expect(text).not.toContain(EMPTY_KEY);
  });

  it("shows no such message while the index runs", async () => {
    stubExplorer(ExplorerIndexPhase.INDEXING);

    expect(await mount()).not.toContain(PAUSED_KEY);
  });
});
