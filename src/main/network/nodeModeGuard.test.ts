import { afterEach, describe, expect, it, vi } from "vitest";
import { IpcErrorCode, NodeMode } from "../../bridge/types";

const mode = vi.hoisted(() => ({ current: "light" as string }));
vi.mock("./nodeMode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./nodeMode")>()),
  getNodeMode: () => mode.current,
}));

const { assertFullNodeMode } = await import("./nodeModeGuard");

afterEach(() => {
  mode.current = NodeMode.LIGHT;
});

describe("assertFullNodeMode", () => {
  it("refuses a geth-only action in light mode", () => {
    expect(() => assertFullNodeMode()).toThrow(IpcErrorCode.LIGHT_MODE);
  });

  it("lets it through in full mode", () => {
    mode.current = NodeMode.FULL;

    expect(() => assertFullNodeMode()).not.toThrow();
  });
});
