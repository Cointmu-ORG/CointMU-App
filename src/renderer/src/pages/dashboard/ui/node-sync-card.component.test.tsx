// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FullNodeProgress } from "@bridge/node-progress";
import { useNodeMode } from "@/shared/model";
import { NodeSyncCard } from "./node-sync-card.component";

const getFullNodeProgress = vi.hoisted(() => vi.fn());
vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  getFullNodeProgress,
}));
vi.mock("@/features/node-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/node-status")>()),
  SyncProgress: ({ sync }: { sync: { status: string } }) => (
    <p>SyncProgress {sync.status}</p>
  ),
  GatewayNodeStatus: () => <p>GatewayNodeStatus</p>,
}));
vi.mock("@/features/validator-keys", () => ({
  ValidatorRunStateRow: () => <p>ValidatorRunStateRow</p>,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const POLL_MS = 2_000;
const PREPARING: FullNodeProgress = { step: "preparing" };

let container: HTMLDivElement;
let root: Root;

async function renderIn(nodeMode: "light" | "full"): Promise<string> {
  window.systemInfo = { nodeMode } as typeof window.systemInfo;
  await act(async () => root.render(<NodeSyncCard />));
  return container.textContent ?? "";
}

beforeEach(() => {
  vi.useFakeTimers();
  getFullNodeProgress.mockReset().mockResolvedValue(PREPARING);
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.systemInfo = undefined;
  useNodeMode.setState({ mode: null });
});

describe("NodeSyncCard", () => {
  it("shows the selected gateway in light mode, not local sync", async () => {
    const text = await renderIn("light");

    expect(text).toContain("GatewayNodeStatus");
    expect(text).not.toContain("SyncProgress");
    expect(getFullNodeProgress).not.toHaveBeenCalled();
  });

  it("shows the local node's sync in full mode", async () => {
    const text = await renderIn("full");

    expect(text).toContain("SyncProgress waiting");
    expect(text).not.toContain("GatewayNodeStatus");
  });

  it.each([null, { step: "ready" }])(
    "shows no sync when main says %j",
    async (progress) => {
      getFullNodeProgress.mockResolvedValue(progress);

      expect(await renderIn("full")).not.toContain("SyncProgress");
    },
  );

  it("keeps the last state when one read fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await renderIn("full");
    getFullNodeProgress.mockRejectedValue(new Error("ipc"));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });

    expect(getFullNodeProgress).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("SyncProgress waiting");
  });

  it("shows the validator line in full mode only", async () => {
    expect(await renderIn("full")).toContain("ValidatorRunStateRow");
    expect(await renderIn("light")).not.toContain("ValidatorRunStateRow");
  });

  it("follows a switch to full while the app runs", async () => {
    await renderIn("light");

    await act(async () => useNodeMode.setState({ mode: "full" }));

    expect(container.textContent).toContain("SyncProgress");
  });
});
