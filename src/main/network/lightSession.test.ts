import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { whenReady: () => Promise.resolve() },
  session: { fromPartition: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: vi.fn() },
}));
// Sentry loads the real electron outside vitest's mocks.
vi.mock("../diagnostics/gatewayReporting", () => ({
  reportGatewayChainFailure: vi.fn(),
}));
vi.mock("../ipc/gatewayIpc", () => ({ broadcastGatewayStatus: vi.fn() }));
vi.mock("../explorerIndex/explorerIndexService", () => ({
  startExplorerIndex: vi.fn(),
}));
vi.mock("./devnetConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./devnetConfig")>()),
  getDevnetConfig: vi.fn(() => null),
}));

vi.mock("../geth/process/gethBinary", () => ({
  resolveGethBinaryPath: vi.fn(),
}));
vi.mock("../geth/process/networkConfig", () => ({
  resolveDataRoot: () => "/data-root",
}));
vi.mock("../geth/process/orphanedGeth", () => ({
  GETH_GRACEFUL_TIMEOUT_MS: 30_000,
  stopOrphanedGeth: vi.fn(async () => undefined),
}));

const MISSING_GETH = join("/missing", "bin", "geth");
const { resolveGethBinaryPath } = await import("../geth/process/gethBinary");
const { stopOrphanedGeth } = await import("../geth/process/orphanedGeth");
const { startExplorerIndex } =
  await import("../explorerIndex/explorerIndexService");
const { getDevnetConfig } = await import("./devnetConfig");
const { runNodeStartup } = await import("../geth/process/nodeStartup");
const { lightStartupSteps, stopLegacyOrphan } = await import("./lightSession");

const DEV_RUN = {
  rpcUrl: "http://devnet.test:8545",
  beaconUrl: "http://devnet.test:5052",
};

beforeEach(() => {
  vi.mocked(startExplorerIndex).mockClear();
  vi.mocked(stopOrphanedGeth).mockClear();
  vi.mocked(getDevnetConfig).mockReturnValue(null);
});

describe("lightStartupSteps", () => {
  it("stops a 1.x orphan once, then waits for the first probe round", async () => {
    const calls: string[] = [];
    let finishRound: () => void = () => undefined;
    const firstRound = new Promise<void>((resolve) => {
      finishRound = () => {
        calls.push("firstRound");
        resolve();
      };
    });
    const stopOrphan = vi.fn(async () => {
      calls.push("stopOrphan");
    });
    const steps = lightStartupSteps({ stopOrphan, firstRound });

    let isSpawned = false;
    const spawned = steps.spawn().then(() => {
      isSpawned = true;
    });
    await steps.stopOrphan();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(isSpawned).toBe(false);
    finishRound();
    await spawned;

    expect(calls).toEqual(["stopOrphan", "firstRound"]);
    expect(stopOrphan).toHaveBeenCalledOnce();
  });

  it("stops the 1.x orphan through the supervisor path, without a bundled geth", async () => {
    vi.mocked(resolveGethBinaryPath).mockReturnValue(MISSING_GETH);

    await runNodeStartup(
      lightStartupSteps({
        stopOrphan: stopLegacyOrphan,
        firstRound: Promise.resolve(),
      }),
    );

    expect(stopOrphanedGeth).toHaveBeenCalledOnce();
    expect(stopOrphanedGeth).toHaveBeenCalledWith(
      "/data-root",
      expect.any(Number),
      join("/missing", "bin", "geth-supervisor.exe"),
    );
  });

  it("runs the orphan stop exactly once through the startup sequence", async () => {
    const stopOrphan = vi.fn(async () => undefined);

    await runNodeStartup(
      lightStartupSteps({ stopOrphan, firstRound: Promise.resolve() }),
    );

    expect(stopOrphan).toHaveBeenCalledOnce();
  });

  it("starts the explorer index on a dev devnet run", async () => {
    vi.mocked(getDevnetConfig).mockReturnValue(DEV_RUN);
    const steps = lightStartupSteps({
      stopOrphan: async () => undefined,
      firstRound: Promise.resolve(),
    });

    await steps.spawn();

    expect(startExplorerIndex).toHaveBeenCalledOnce();
  });

  it("starts the explorer index on the gateways without a devnet config", async () => {
    const steps = lightStartupSteps({
      stopOrphan: async () => undefined,
      firstRound: Promise.resolve(),
    });

    await steps.spawn();

    expect(startExplorerIndex).toHaveBeenCalledOnce();
  });

  it("starts the explorer index only after the first gateway round", async () => {
    let finishRound = (): void => {};
    const firstRound = new Promise<void>((resolve) => (finishRound = resolve));
    const spawning = lightStartupSteps({
      stopOrphan: async () => undefined,
      firstRound,
    }).spawn();

    await Promise.resolve();
    expect(startExplorerIndex).not.toHaveBeenCalled();
    finishRound();
    await spawning;
    expect(startExplorerIndex).toHaveBeenCalledOnce();
  });
});
