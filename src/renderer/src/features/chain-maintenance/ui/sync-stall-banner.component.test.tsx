// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SyncStallStep } from "@bridge/types";
import { SyncStallBanner } from "./sync-stall-banner.component";

const stall = vi.hoisted(() => ({ step: null as string | null }));
vi.mock("../lib/sync-stall.hook", () => ({ useSyncStall: () => stall.step }));
vi.mock("../lib/chain-resync.hook", () => ({
  useChainResync: () => ({ open: vi.fn() }),
}));
vi.mock("./chain-resync-dialogs.component", () => ({
  ChainResyncDialogs: () => null,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function renderStep(step: SyncStallStep | null): void {
  stall.step = step;
  act(() => root.render(<SyncStallBanner />));
}

beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => act(() => root.unmount()));

describe("SyncStallBanner", () => {
  it("shows nothing while the node is healthy", () => {
    renderStep(null);

    expect(container.textContent).toBe("");
  });

  it("reports a geth that does not answer, without offering a resync", () => {
    renderStep(SyncStallStep.NO_ANSWER);

    const banner = container.querySelector('[role="alert"]');
    expect(banner?.textContent).toBe(
      "node:syncStall.noAnswerTitlenode:syncStall.step.no-answer",
    );
    expect(container.querySelector("button")).toBeNull();
  });

  it("offers the resync once the automatic steps did not help", () => {
    renderStep(SyncStallStep.NEEDS_RESYNC);

    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.querySelector("button")?.textContent).toBe(
      "node:syncStall.resync",
    );
  });
});
