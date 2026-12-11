// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAdvancedStore } from "./advanced.store";

vi.mock("@/shared/api", () => ({
  getSetting: vi.fn().mockResolvedValue(undefined),
  setSetting: vi.fn(),
}));

const DATADIR = "/data/cointmu";
const DB_SIZE_BYTES = 4096;

beforeEach(() => {
  window.api = {
    getDatadir: vi.fn().mockResolvedValue(DATADIR),
    getChainDbSize: vi.fn().mockResolvedValue(DB_SIZE_BYTES),
  } as never;
});

afterEach(() => {
  window.systemInfo = undefined;
});

describe("fetchStorageInfo", () => {
  it("reads the data folder but not the chain database size in light mode", async () => {
    window.systemInfo = { nodeMode: "light" } as typeof window.systemInfo;

    await useAdvancedStore.getState().fetchStorageInfo();

    expect(window.api.getChainDbSize).not.toHaveBeenCalled();
    expect(useAdvancedStore.getState().storage).toEqual({
      datadir: DATADIR,
      dbSize: 0,
    });
  });

  it("reads both in full mode", async () => {
    window.systemInfo = { nodeMode: "full" } as typeof window.systemInfo;

    await useAdvancedStore.getState().fetchStorageInfo();

    expect(useAdvancedStore.getState().storage).toEqual({
      datadir: DATADIR,
      dbSize: DB_SIZE_BYTES,
    });
  });
});
