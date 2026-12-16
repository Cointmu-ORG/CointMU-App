import { describe, expect, it, vi } from "vitest";
import { NODE_CHANNELS } from "../../../bridge/ipc-channels";
import { NodeBlockReason, NodeRecoveryStage } from "../../../bridge/types";
import type { AppStore } from "../../store/appStore";

const send = vi.hoisted(() => vi.fn());
vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/cointmu-node-recovery-test", isPackaged: false },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send } }] },
}));
// The real SDK imports electron itself, past the mock above.
vi.mock("@sentry/electron/main", () => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  withScope: vi.fn(),
}));

const { ensureNodeRecovery } = await import("./nodeRecovery");
const { getNodeRecovery } = await import("../process/gethProcess");

const store = {
  get: () => undefined,
  set: () => undefined,
} as unknown as AppStore;

describe("ensureNodeRecovery", () => {
  it("lets a full-mode block reach the windows", () => {
    ensureNodeRecovery(store);

    getNodeRecovery()?.blockStart(NodeBlockReason.OFF_CAMPUS_NO_GATEWAY);

    expect(send).toHaveBeenCalledWith(
      NODE_CHANNELS.RECOVERY,
      expect.objectContaining({
        stage: NodeRecoveryStage.BLOCKED,
        reason: NodeBlockReason.OFF_CAMPUS_NO_GATEWAY,
      }),
    );
  });

  it("attaches one recovery however often full mode is entered", () => {
    const first = ensureNodeRecovery(store);

    expect(ensureNodeRecovery(store)).toBe(first);
    expect(getNodeRecovery()).toBe(first);
  });
});
