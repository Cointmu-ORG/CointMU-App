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

const SUPERVISOR = join(
  "/app",
  "resources",
  "bin",
  "win",
  "node-supervisor.exe",
);
vi.mock("../geth/process/nodeLaunch", () => ({
  resolveSupervisorPath: () => SUPERVISOR,
}));
vi.mock("../geth/process/networkConfig", () => ({
  resolveDataRoot: () => "/data-root",
  nodeRoot: () => "/user-data/node",
}));
vi.mock("../geth/process/orphanedGeth", () => ({
  GETH_GRACEFUL_TIMEOUT_MS: 30_000,
  NIMBUS_GRACEFUL_TIMEOUT_MS: 20_000,
  stopNodeOrphans: vi.fn(async () => []),
}));

vi.mock("../validatorKeys/startGuard", () => ({
  removeRecordedPassword: vi.fn(async () => undefined),
}));

vi.mock("../validatorKeys/keyGuard", () => ({
  recordOrphanRunEnd: vi.fn(),
}));

const { removeRecordedPassword } = await import("../validatorKeys/startGuard");
const { stopNodeOrphans } = await import("../geth/process/orphanedGeth");
const { recordOrphanRunEnd } = await import("../validatorKeys/keyGuard");
const { startExplorerIndex } =
  await import("../explorerIndex/explorerIndexService");
const { getDevnetConfig } = await import("./devnetConfig");
const { runNodeStartup } = await import("../geth/process/nodeStartup");
const { lightStartupSteps, stopNodeOrphansAtStart } =
  await import("./lightSession");

const STORE = { get: () => undefined, set: () => undefined };
const DEV_RUN = {
  rpcUrl: "http://devnet.test:8545",
  beaconUrl: "http://devnet.test:5052",
};

beforeEach(() => {
  vi.mocked(startExplorerIndex).mockClear();
  vi.mocked(stopNodeOrphans).mockClear();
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

  it("stops Nimbus, then the 2.0 geth, then the 1.x geth, through node-supervisor.exe", async () => {
    await runNodeStartup(
      lightStartupSteps({
        stopOrphan: () => stopNodeOrphansAtStart(STORE),
        firstRound: Promise.resolve(),
      }),
    );

    expect(stopNodeOrphans).toHaveBeenCalledOnce();
    expect(stopNodeOrphans).toHaveBeenCalledWith([
      {
        client: "nimbus",
        root: "/user-data/node",
        gracefulTimeoutMs: 20_000,
        supervisor: SUPERVISOR,
      },
      {
        client: "geth",
        root: "/user-data/node",
        gracefulTimeoutMs: 30_000,
        supervisor: SUPERVISOR,
      },
      {
        client: "geth",
        root: "/data-root",
        gracefulTimeoutMs: 30_000,
        supervisor: SUPERVISOR,
      },
    ]);
  });

  it("removes a password file a crash left, once no Nimbus runs (N8)", async () => {
    const order: string[] = [];
    vi.mocked(stopNodeOrphans).mockImplementationOnce(async () => {
      order.push("orphans");
      return [];
    });
    vi.mocked(removeRecordedPassword).mockImplementationOnce(async () => {
      order.push("password");
    });

    await stopNodeOrphansAtStart(STORE);

    expect(order).toEqual(["orphans", "password"]);
    expect(removeRecordedPassword).toHaveBeenLastCalledWith(
      STORE,
      "/user-data/node",
    );
  });

  it("records the key's last run only when a Nimbus orphan was running (L4)", async () => {
    const nimbus = {
      client: "nimbus" as const,
      root: "/user-data/node",
      gracefulTimeoutMs: 20_000,
    };
    vi.mocked(stopNodeOrphans).mockResolvedValueOnce([]);
    await stopNodeOrphansAtStart(STORE);
    expect(recordOrphanRunEnd).not.toHaveBeenCalled();

    vi.mocked(stopNodeOrphans).mockResolvedValueOnce([nimbus]);
    await stopNodeOrphansAtStart(STORE);

    expect(recordOrphanRunEnd).toHaveBeenCalledWith(STORE, expect.any(Number));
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
