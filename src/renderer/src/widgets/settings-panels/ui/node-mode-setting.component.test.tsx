// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NodeBlockReason,
  SwitchRefusal,
  type FullModeAvailability,
  type SwitchResult,
} from "@bridge/types";
import { useNodeMode } from "@/shared/model";
import { NodeModeSetting } from "./node-mode-setting.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

const api = vi.hoisted(() => ({
  getFullModeAvailability: vi.fn(),
  setNodeMode: vi.fn(),
  getFullNodeProgress: vi.fn(),
}));
vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  getFullModeAvailability: api.getFullModeAvailability,
  setNodeMode: api.setNodeMode,
  getFullNodeProgress: api.getFullNodeProgress,
}));

const ENOUGH: FullModeAvailability = {
  resources: {
    isEnough: true,
    freeDiskBytes: 1,
    totalRamBytes: 1,
    shortfall: [],
  },
  refusal: null,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  api.getFullModeAvailability.mockResolvedValue(ENOUGH);
  api.setNodeMode.mockResolvedValue({ ok: true } satisfies SwitchResult);
  api.getFullNodeProgress.mockResolvedValue(null);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useNodeMode.setState({ mode: null });
  vi.clearAllMocks();
});

async function render(): Promise<void> {
  await act(async () => {
    root.render(<NodeModeSetting />);
  });
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

describe("NodeModeSetting", () => {
  it("shows Light selected by default", async () => {
    await render();

    expect(
      button("settings:networkSettings.nodeMode.light").getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
    expect(
      button("settings:networkSettings.nodeMode.full").getAttribute(
        "aria-pressed",
      ),
    ).toBe("false");
  });

  it("disables Full with the disk reason", async () => {
    api.getFullModeAvailability.mockResolvedValue({
      ...ENOUGH,
      resources: { ...ENOUGH.resources, isEnough: false, shortfall: ["disk"] },
    });

    await render();

    expect(button("settings:networkSettings.nodeMode.full").disabled).toBe(
      true,
    );
    expect(container.textContent).toContain(
      "settings:networkSettings.nodeMode.disk",
    );
  });

  it("disables Full with the start refusal from main", async () => {
    api.getFullModeAvailability.mockResolvedValue({
      ...ENOUGH,
      refusal: { reason: NodeBlockReason.NO_BOOTNODES },
    });

    await render();

    expect(button("settings:networkSettings.nodeMode.full").disabled).toBe(
      true,
    );
    expect(container.textContent).toContain("node:recovery.hint.NO_BOOTNODES");
  });

  it("asks main to switch to full and says reads stay on the servers", async () => {
    await render();

    await act(async () => {
      button("settings:networkSettings.nodeMode.full").click();
    });

    expect(api.setNodeMode).toHaveBeenCalledWith({ mode: "full" });
    expect(container.textContent).toContain(
      "settings:networkSettings.nodeMode.starting",
    );
  });

  it("drops the starting note when the start fails and light mode runs again", async () => {
    await render();
    await act(async () => {
      button("settings:networkSettings.nodeMode.full").click();
    });

    // Main runs full mode for the start, then falls back to light (R19).
    act(() => useNodeMode.setState({ mode: "full" }));
    act(() => useNodeMode.setState({ mode: "light" }));

    expect(container.textContent).not.toContain(
      "settings:networkSettings.nodeMode.starting",
    );
  });

  it("replaces the starting note with the progress, up to ready", async () => {
    api.getFullNodeProgress.mockResolvedValue({ step: "ready" });
    await render();
    await act(async () => {
      button("settings:networkSettings.nodeMode.full").click();
    });

    await act(async () => useNodeMode.setState({ mode: "full" }));

    expect(container.textContent).toContain(
      "settings:networkSettings.nodeMode.progress.ready",
    );
    expect(container.textContent).not.toContain(
      "settings:networkSettings.nodeMode.starting",
    );
  });

  it("does not bring the starting note back when the start fails", async () => {
    vi.useFakeTimers();
    api.getFullNodeProgress.mockResolvedValueOnce({ step: "preparing" });
    await render();
    await act(async () => {
      button("settings:networkSettings.nodeMode.full").click();
    });
    await act(async () => useNodeMode.setState({ mode: "full" }));
    expect(container.textContent).toContain("progress.preparing");

    // Main cleared the progress; the next poll answers null.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    vi.useRealTimers();

    expect(container.textContent).not.toContain("progress.preparing");
    expect(container.textContent).not.toContain(
      "settings:networkSettings.nodeMode.starting",
    );
  });

  it("shows the progress of an app that started in full mode", async () => {
    useNodeMode.setState({ mode: "full" });
    api.getFullNodeProgress.mockResolvedValue({ step: "preparing" });

    await render();

    expect(container.textContent).toContain(
      "settings:networkSettings.nodeMode.progress.preparing",
    );
  });

  it("still says that leaving full failed while the progress shows", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    useNodeMode.setState({ mode: "full" });
    api.getFullNodeProgress.mockResolvedValue({ step: "preparing" });
    api.setNodeMode.mockRejectedValue(new Error("ipc"));
    await render();

    await act(async () => {
      button("settings:networkSettings.nodeMode.light").click();
    });

    expect(container.textContent).toContain(
      "settings:networkSettings.nodeMode.switchFailed",
    );
  });

  it("asks for confirmation before leaving full with a validator", async () => {
    useNodeMode.setState({ mode: "full" });
    api.setNodeMode.mockResolvedValueOnce({
      ok: false,
      reason: SwitchRefusal.NEEDS_CONFIRMATION,
    } satisfies SwitchResult);
    await render();

    await act(async () => {
      button("settings:networkSettings.nodeMode.light").click();
    });
    expect(document.body.textContent).toContain(
      "settings:networkSettings.nodeMode.confirmBody",
    );
    await act(async () => {
      button("settings:networkSettings.nodeMode.confirm").click();
    });

    expect(api.setNodeMode).toHaveBeenLastCalledWith({
      mode: "light",
      isConfirmed: true,
    });
  });

  it("shows that the check failed when main cannot answer", async () => {
    api.getFullModeAvailability.mockRejectedValue(new Error("ipc"));

    await render();

    expect(container.textContent).toContain(
      "settings:networkSettings.nodeMode.checkFailed",
    );
    expect(button("settings:networkSettings.nodeMode.full").disabled).toBe(
      true,
    );
  });
});
