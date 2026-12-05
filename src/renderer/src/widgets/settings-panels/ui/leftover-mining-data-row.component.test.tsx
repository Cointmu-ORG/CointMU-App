// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeftoverMiningDataRow } from "./leftover-mining-data-row.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const dag = vi.hoisted(() => ({
  getDagInfo: vi.fn(),
  deleteDag: vi.fn(),
}));
vi.mock("@/features/chain-maintenance", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/chain-maintenance")>()),
  getDagInfo: dag.getDagInfo,
  deleteDag: dag.deleteDag,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const DAG_BYTES = 1_073_741_824;
let root: Root;
let container: HTMLDivElement;

async function mount(): Promise<void> {
  await act(async () => {
    root.render(<LeftoverMiningDataRow isNodeStarting={false} />);
  });
}

async function clickButton(label: string): Promise<void> {
  const button = [...document.body.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  );
  expect(button).toBeDefined();
  await act(async () => button?.click());
}

describe("LeftoverMiningDataRow", () => {
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    dag.deleteDag.mockResolvedValue(undefined);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it("is hidden when 1.x left no DAG files", async () => {
    dag.getDagInfo.mockResolvedValue({ sizeBytes: 0 });

    await mount();

    expect(container.innerHTML).toBe("");
  });

  it("deletes only after the confirmation, then disappears", async () => {
    dag.getDagInfo
      .mockResolvedValueOnce({ sizeBytes: DAG_BYTES })
      .mockResolvedValue({ sizeBytes: 0 });

    await mount();
    expect(container.textContent).toContain("settings:maintenance.dagTitle");
    expect(dag.deleteDag).not.toHaveBeenCalled();

    await clickButton("settings:maintenance.dagButton");
    expect(document.body.textContent).toContain(
      "settings:maintenance.dagConfirmTitle",
    );
    expect(dag.deleteDag).not.toHaveBeenCalled();

    await clickButton("settings:maintenance.dagConfirm");
    expect(dag.deleteDag).toHaveBeenCalledOnce();
    expect(container.innerHTML).toBe("");
  });
});
