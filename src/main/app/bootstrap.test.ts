import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NetworkProfile } from "../network/networkProfiles";

const electronApp = vi.hoisted(() => ({
  isPackaged: false,
  appPath: "",
  setPath: vi.fn(),
  exit: vi.fn(),
  showErrorBox: vi.fn(),
}));
const USER_DATA = "/home/someone/.config/CointMU";

vi.mock("electron", () => ({
  app: {
    get isPackaged() {
      return electronApp.isPackaged;
    },
    getAppPath: () => electronApp.appPath,
    getPath: () => USER_DATA,
    setPath: electronApp.setPath,
    exit: electronApp.exit,
  },
  dialog: { showErrorBox: electronApp.showErrorBox },
}));
vi.mock("../diagnostics/logging", () => ({ initLogging: vi.fn() }));
vi.mock("../diagnostics/errorReporting", () => ({
  initErrorReporting: vi.fn(),
}));

const KEPT = "COINTMU_TEST_FROM_ENV";
const LOADED = "COINTMU_TEST_FROM_FILE";

async function runBootstrap(): Promise<void> {
  vi.resetModules();
  await import("./bootstrap");
}

describe("bootstrap .env loading", () => {
  beforeEach(() => {
    electronApp.appPath = mkdtempSync(join(tmpdir(), "cointmu-env-"));
    writeFileSync(
      join(electronApp.appPath, ".env"),
      `${KEPT}=from-file\n${LOADED}=from-file\n`,
    );
  });

  afterEach(() => {
    rmSync(electronApp.appPath, { recursive: true, force: true });
    delete process.env[KEPT];
    delete process.env[LOADED];
  });

  it("loads .env in dev but keeps values already in the environment", async () => {
    electronApp.isPackaged = false;
    process.env[KEPT] = "from-env";

    await runBootstrap();

    expect(process.env[KEPT]).toBe("from-env");
    expect(process.env[LOADED]).toBe("from-file");
  });

  it("does not load .env in a packaged app", async () => {
    electronApp.isPackaged = true;

    await runBootstrap();

    expect(process.env[LOADED]).toBeUndefined();
  });

  it("starts without a .env in dev", async () => {
    electronApp.isPackaged = false;
    rmSync(join(electronApp.appPath, ".env"));

    await expect(runBootstrap()).resolves.toBeUndefined();
  });
});

describe("bootstrap devnet mode", () => {
  const RPC = "http://192.0.2.7:8586";
  const BEACON = "http://192.0.2.7:8587";

  async function activeDevnet(): Promise<unknown> {
    const { getDevnetConfig } = await import("../network/devnetConfig");
    return getDevnetConfig();
  }

  beforeEach(() => {
    electronApp.appPath = mkdtempSync(join(tmpdir(), "cointmu-env-"));
    vi.stubEnv("MAIN_VITE_DEVNET", "1");
    vi.stubEnv("MAIN_VITE_DEVNET_RPC", RPC);
    vi.stubEnv("MAIN_VITE_DEVNET_BEACON", BEACON);
  });

  afterEach(() => {
    rmSync(electronApp.appPath, { recursive: true, force: true });
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("ignores the devnet env in a packaged build", async () => {
    electronApp.isPackaged = true;

    await runBootstrap();

    expect(await activeDevnet()).toBeNull();
    expect(electronApp.setPath).not.toHaveBeenCalled();
    expect(electronApp.exit).not.toHaveBeenCalled();
  });

  it("uses the env endpoints and a -devnet profile in a dev run", async () => {
    electronApp.isPackaged = false;

    await runBootstrap();

    expect(await activeDevnet()).toEqual({ rpcUrl: RPC, beaconUrl: BEACON });
    expect(electronApp.setPath).toHaveBeenCalledWith(
      "userData",
      `${USER_DATA}-devnet`,
    );
  });

  it("refuses to start when an endpoint is missing", async () => {
    electronApp.isPackaged = false;
    vi.stubEnv("MAIN_VITE_DEVNET_RPC", "");

    await runBootstrap();

    expect(electronApp.showErrorBox).toHaveBeenCalledWith(
      "CointMU network settings",
      "MAIN_VITE_DEVNET_RPC is not set",
    );
    expect(electronApp.exit).toHaveBeenCalledWith(1);
    expect(await activeDevnet()).toBeNull();
    expect(electronApp.setPath).not.toHaveBeenCalled();
  });

  it("records the devnet profile in a dev run", async () => {
    electronApp.isPackaged = false;

    await runBootstrap();

    expect((await activeProfile()).id).toBe("devnet");
  });
});

async function activeProfile(): Promise<NetworkProfile> {
  const { getActiveProfile } = await import("../network/activeNetwork");
  return getActiveProfile();
}

describe("bootstrap network profile", () => {
  const PIN = Buffer.alloc(32, 7).toString("base64");
  const GATEWAYS = JSON.stringify([
    {
      id: "gw1",
      kind: "internal",
      rpcUrl: "https://192.0.2.7:8545",
      beaconUrl: "https://192.0.2.7:5052",
      pins: [PIN],
    },
  ]);

  beforeEach(() => {
    electronApp.appPath = mkdtempSync(join(tmpdir(), "cointmu-env-"));
    electronApp.isPackaged = true;
  });

  afterEach(() => {
    rmSync(electronApp.appPath, { recursive: true, force: true });
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("runs mainnet with the gateways baked into the build", async () => {
    vi.stubEnv("MAIN_VITE_MAINNET_GATEWAYS", GATEWAYS);

    await runBootstrap();

    const profile = await activeProfile();
    expect(profile.id).toBe("mainnet");
    expect(profile.endpoints).toHaveLength(1);
    expect(electronApp.setPath).not.toHaveBeenCalled();
    expect(electronApp.exit).not.toHaveBeenCalled();
  });

  it("runs a packaged QA build on the devnet gateways in its -devnet folder", async () => {
    vi.stubEnv("MAIN_VITE_QA_DEVNET", "1");
    vi.stubEnv("MAIN_VITE_DEVNET_GATEWAYS", GATEWAYS);

    await runBootstrap();

    const profile = await activeProfile();
    expect(profile.id).toBe("devnet");
    expect(profile.endpoints).toHaveLength(1);
    expect(electronApp.setPath).toHaveBeenCalledWith(
      "userData",
      expect.stringMatching(/-devnet$/),
    );
    expect(electronApp.exit).not.toHaveBeenCalled();
  });

  it("refuses to start a packaged QA build without devnet gateways", async () => {
    vi.stubEnv("MAIN_VITE_QA_DEVNET", "1");

    await runBootstrap();

    expect(electronApp.showErrorBox).toHaveBeenCalledWith(
      "CointMU network settings",
      "This QA build runs the devnet but was built without MAIN_VITE_DEVNET_GATEWAYS",
    );
    expect(electronApp.exit).toHaveBeenCalledWith(1);
    expect(electronApp.setPath).not.toHaveBeenCalled();
  });

  it("refuses to start with a broken gateway list", async () => {
    vi.stubEnv("MAIN_VITE_MAINNET_GATEWAYS", "[{");

    await runBootstrap();

    expect(electronApp.showErrorBox).toHaveBeenCalledWith(
      "CointMU network settings",
      "MAIN_VITE_MAINNET_GATEWAYS is not valid JSON",
    );
    expect(electronApp.exit).toHaveBeenCalledWith(1);
  });
});
