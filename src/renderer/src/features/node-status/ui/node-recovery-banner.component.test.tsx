// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NodeBlockReason,
  NodeRecoveryStage,
  type NodeRecoveryEvent,
} from "@bridge/types";
import { formatDateTime } from "@/shared/lib";
import { NodeRecoveryBanner } from "./node-recovery-banner.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options === undefined ? key : `${key}${JSON.stringify(options)}`,
    i18n: { language: "en" },
  }),
}));

vi.mock("@/shared/ui", () => ({ LogActions: () => null }));

let event: NodeRecoveryEvent | null = null;
vi.mock("../lib/node-recovery.hook", () => ({
  useNodeRecovery: () => ({ event, isRetrying: false, retry: vi.fn() }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const AT_MS = 1_800_000_000_000;

let container: HTMLDivElement;
let root: Root;

function render(next: NodeRecoveryEvent): string {
  event = next;
  act(() => root.render(<NodeRecoveryBanner />));
  return container.textContent ?? "";
}

beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  event = null;
});

describe("NodeRecoveryBanner fork refusal", () => {
  it("names the fork, its epoch and its date in the FORK_UNSUPPORTED hint", () => {
    const text = render({
      stage: NodeRecoveryStage.BLOCKED,
      reason: NodeBlockReason.FORK_UNSUPPORTED,
      fork: { name: "HEZE", epoch: 4096, atMs: AT_MS },
    });

    expect(text).toContain("node:recovery.hint.FORK_UNSUPPORTED{");
    expect(text).toContain('"fork":"HEZE"');
    expect(text).toContain('"epoch":4096');
    expect(text).toContain(`"date":"${formatDateTime(AT_MS, "en")}"`);
  });

  it("uses the unknown-schedule hint when the epoch is unreadable", () => {
    const text = render({
      stage: NodeRecoveryStage.BLOCKED,
      reason: NodeBlockReason.FORK_UNSUPPORTED,
      fork: { name: "0xdeadbeef", epoch: null, atMs: null },
    });

    expect(text).toContain("node:recovery.hint.FORK_UNSUPPORTED_UNKNOWN{");
    expect(text).toContain('"fork":"0xdeadbeef"');
  });
});
