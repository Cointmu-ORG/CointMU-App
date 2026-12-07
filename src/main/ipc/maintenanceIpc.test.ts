import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAINTENANCE_CHANNELS } from "../../bridge/ipc-channels";

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
const mode = vi.hoisted(() => ({ current: "light" }));
const startup = vi.hoisted(() => ({ isRunning: false }));

vi.mock("electron", () => ({
  app: { getPath: () => "/home/user" },
  session: { defaultSession: {} },
  ipcMain: {
    handle: (channel: string, handler: Handler) =>
      handlers.set(channel, handler),
  },
}));
vi.mock("../app/appCache", () => ({ clearAppCache: vi.fn() }));
vi.mock("../explorerIndex/explorerIndexService", () => ({
  requestIndexRebuild: vi.fn(),
}));
vi.mock("../tokens/tokenScanService", () => ({ resetTokenScan: vi.fn() }));
vi.mock("../tokens/nftMedia", () => ({ clearNftMediaCache: vi.fn() }));
vi.mock("../geth/process/nodeStartup", () => ({
  assertNodeStarted: () => {
    if (startup.isRunning) throw new Error("NODE_STARTING");
  },
}));
vi.mock("../geth/process/networkConfig", () => ({
  resolveDataDir: () => "/data/1912",
}));
vi.mock("../geth/process/legacyChainData", () => ({
  legacyChainDataSizeBytes: vi.fn().mockResolvedValue(42),
  deleteLegacyChainData: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../network/nodeMode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../network/nodeMode")>()),
  getNodeMode: () => mode.current,
}));

const legacy = await import("../geth/process/legacyChainData");
const { registerMaintenanceHandlers } = await import("./maintenanceIpc");

const invoke = (channel: string, ...args: unknown[]): Promise<unknown> =>
  Promise.resolve().then(() => handlers.get(channel)?.({}, ...args));

beforeEach(() => {
  handlers.clear();
  vi.clearAllMocks();
  mode.current = "light";
  startup.isRunning = false;
  registerMaintenanceHandlers();
});

describe("1.x chain data IPC", () => {
  it("reports the size of the active datadir's 1.x chain data", async () => {
    await expect(
      invoke(MAINTENANCE_CHANNELS.GET_LEGACY_CHAIN_DATA_INFO),
    ).resolves.toEqual({ sizeBytes: 42 });
    expect(legacy.legacyChainDataSizeBytes).toHaveBeenCalledWith("/data/1912");
  });

  it("deletes the chain data of the datadir main resolves", async () => {
    await invoke(MAINTENANCE_CHANNELS.DELETE_LEGACY_CHAIN_DATA);

    expect(legacy.deleteLegacyChainData).toHaveBeenCalledWith("/data/1912");
  });

  it("refuses a path or any other argument from the renderer", async () => {
    await expect(
      invoke(MAINTENANCE_CHANNELS.DELETE_LEGACY_CHAIN_DATA, "/"),
    ).rejects.toThrow(TypeError);
    expect(legacy.deleteLegacyChainData).not.toHaveBeenCalled();
  });

  it("waits for the startup orphan stop: a 1.x geth may still hold it", async () => {
    startup.isRunning = true;

    await expect(
      invoke(MAINTENANCE_CHANNELS.DELETE_LEGACY_CHAIN_DATA),
    ).rejects.toThrow("NODE_STARTING");
    expect(legacy.deleteLegacyChainData).not.toHaveBeenCalled();
  });

  it("refuses in full mode, where the local geth uses that folder", async () => {
    mode.current = "full";

    await expect(
      invoke(MAINTENANCE_CHANNELS.DELETE_LEGACY_CHAIN_DATA),
    ).rejects.toThrow();
    expect(legacy.deleteLegacyChainData).not.toHaveBeenCalled();
  });
});
