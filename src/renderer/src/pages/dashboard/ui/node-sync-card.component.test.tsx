// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNodeMode } from "@/shared/model";
import { NodeSyncCard } from "./node-sync-card.component";

vi.mock("@/features/node-status", () => ({
  useSyncStatus: () => ({ status: "syncing" }),
  SyncProgress: () => <p>SyncProgress</p>,
  GatewayNodeStatus: () => <p>GatewayNodeStatus</p>,
}));
vi.mock("@/features/validator-keys", () => ({
  ValidatorRunStateRow: () => <p>ValidatorRunStateRow</p>,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function renderIn(nodeMode: "light" | "full", isConnected: boolean): string {
  window.systemInfo = { nodeMode } as typeof window.systemInfo;
  act(() => root.render(<NodeSyncCard isConnected={isConnected} />));
  return container.textContent ?? "";
}

beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  window.systemInfo = undefined;
  useNodeMode.setState({ mode: null });
});

describe("NodeSyncCard", () => {
  it("shows the selected gateway in light mode, not local sync", () => {
    const text = renderIn("light", true);

    expect(text).toContain("GatewayNodeStatus");
    expect(text).not.toContain("SyncProgress");
  });

  it("still shows the gateway state in light mode when no read answers", () => {
    expect(renderIn("light", false)).toContain("GatewayNodeStatus");
  });

  it("keeps the local node's sync view in full mode", () => {
    const text = renderIn("full", true);

    expect(text).toContain("SyncProgress");
    expect(text).not.toContain("GatewayNodeStatus");
  });

  it("shows the validator line in full mode only, also while disconnected", () => {
    expect(renderIn("full", false)).toContain("ValidatorRunStateRow");
    expect(renderIn("light", true)).not.toContain("ValidatorRunStateRow");
  });

  it("follows a switch to full while the app runs", () => {
    renderIn("light", true);

    act(() => useNodeMode.setState({ mode: "full" }));

    expect(container.textContent).toContain("SyncProgress");
  });
});
