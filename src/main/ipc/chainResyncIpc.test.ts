import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHAINDATA_CHANNELS } from "../../bridge/ipc-channels";
import { GatewayUnreachableError } from "../network/gatewayHttp";
import type { AppStore } from "../store/appStore";

const CHECK_INTERVAL_MS = 60_000;
const BACKUP_HEAD_KEY = "chainResyncBackupHead";
const OLD_HEAD = 1_000;
const SERVER_HEAD = "0x1000";

const handlers = vi.hoisted(
  () => new Map<string, (...args: unknown[]) => Promise<unknown>>(),
);
const mocks = vi.hoisted(() => ({
  callGethRpc: vi.fn(),
  callLocalGeth: vi.fn(),
  removeBackups: vi.fn(async () => undefined),
  resync: vi.fn(),
  hasGethExited: false,
}));
vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: () => Promise<unknown>) =>
      handlers.set(channel, handler),
  },
}));
vi.mock("../geth/rpc/rpcUtils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../geth/rpc/rpcUtils")>()),
  callGethRpc: mocks.callGethRpc,
}));
vi.mock("../geth/rpc/localGeth", () => ({
  callLocalGeth: mocks.callLocalGeth,
}));
vi.mock("../geth/recovery/chaindataQuarantine", () => ({
  listChainDataBackups: async () => [],
  removeChainDataBackups: mocks.removeBackups,
}));
vi.mock("../geth/process/chainResync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../geth/process/chainResync")>()),
  resyncFromGenesis: mocks.resync,
}));
vi.mock("../geth/process/networkConfig", () => ({
  gethDataDir: () => "/data",
}));
vi.mock("../geth/process/gethProcess", () => ({
  getNodeRecovery: () => null,
  hasGethExited: () => mocks.hasGethExited,
  killGethProcess: vi.fn(),
  spawnGethProcess: vi.fn(),
}));
vi.mock("../tokens/tokenScanService", () => ({ setTokenScanPaused: vi.fn() }));
vi.mock("../app/directorySize", () => ({ getDirectorySize: async () => 0 }));
vi.mock("../network/nodeModeGuard", () => ({ assertFullNodeMode: vi.fn() }));

const { registerChainResyncHandlers } = await import("./chainResyncIpc");

let settings: Map<string, unknown>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  mocks.hasGethExited = false;
  settings = new Map([[BACKUP_HEAD_KEY, OLD_HEAD]]);
  mocks.callGethRpc.mockResolvedValue(SERVER_HEAD);
  registerChainResyncHandlers({
    get: (key: string) => settings.get(key),
    set: (key: string, value: unknown) => settings.set(key, value),
    delete: (key: string) => settings.delete(key),
  } as unknown as AppStore);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  handlers.clear();
});

describe("the resync backup (#264)", () => {
  it.each([
    ["is still at block 0", async () => ({ result: "0x0" })],
    ["is below the old head", async () => ({ result: "0x3e7" })],
    ["answers with an error", async () => ({ error: { code: -32000 } })],
    [
      "does not answer",
      async () => {
        throw new GatewayUnreachableError("no geth");
      },
    ],
  ])(
    "stays while the local geth %s, whatever a server says",
    async (_, geth) => {
      mocks.callLocalGeth.mockImplementation(geth);

      await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);

      expect(mocks.removeBackups).not.toHaveBeenCalled();
      expect(settings.get(BACKUP_HEAD_KEY)).toBe(OLD_HEAD);
    },
  );

  it("stays at block 0 even when the old chain had no blocks", async () => {
    settings.set(BACKUP_HEAD_KEY, 0);
    mocks.callLocalGeth.mockResolvedValue({ result: "0x0" });

    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);

    expect(mocks.removeBackups).not.toHaveBeenCalled();
  });

  it("stays when geth is off and another program answers on its port", async () => {
    mocks.hasGethExited = true;
    mocks.callLocalGeth.mockResolvedValue({ result: SERVER_HEAD });

    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);

    expect(mocks.removeBackups).not.toHaveBeenCalled();
  });

  it("goes once the local geth reaches the old head", async () => {
    mocks.callLocalGeth.mockResolvedValue({ result: "0x3e8" });

    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);

    expect(mocks.removeBackups).toHaveBeenCalledOnce();
    expect(settings.has(BACKUP_HEAD_KEY)).toBe(false);
  });

  it("remembers the local head, not a server's", async () => {
    mocks.callLocalGeth.mockResolvedValue({ result: "0x32" });
    mocks.resync.mockImplementation(async (deps) => deps.readHeadBlock());

    const head = await handlers.get(CHAINDATA_CHANNELS.RESYNC)?.({});

    expect(head).toBe(50);
  });
});
