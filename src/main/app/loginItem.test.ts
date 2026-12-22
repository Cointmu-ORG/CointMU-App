import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "electron";
import {
  applyLoginItem,
  isLoginItemSupported,
  repointLoginItem,
  syncLoginItemFromOs,
} from "./loginItem";

vi.mock("electron", () => ({
  app: {
    isPackaged: true,
    getLoginItemSettings: vi.fn(() => ({ openAtLogin: false })),
    setLoginItemSettings: vi.fn(),
  },
}));

const REAL_PLATFORM = process.platform;

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value: platform });
}

function createStore(general: Record<string, unknown>): {
  get: (key: string) => unknown;
  set: ReturnType<typeof vi.fn>;
} {
  return {
    get: (key: string) => general[key.replace("general.", "")],
    set: vi.fn(),
  };
}

describe("login item", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    setPlatform(REAL_PLATFORM);
  });

  it("shows what Windows will do instead of the stored default", () => {
    setPlatform("win32");
    const store = createStore({ launchAtLogin: true, openInBackground: true });

    syncLoginItemFromOs(store);

    expect(app.getLoginItemSettings).toHaveBeenCalledWith({
      args: ["--open-in-background"],
    });
    expect(store.set).toHaveBeenCalledWith("general.launchAtLogin", false);
  });

  it("registers the background argument on Windows only", () => {
    const store = createStore({ launchAtLogin: true, openInBackground: true });

    setPlatform("win32");
    applyLoginItem(store);
    setPlatform("darwin");
    applyLoginItem(store);

    expect(vi.mocked(app.setLoginItemSettings).mock.calls).toEqual([
      [{ openAtLogin: true, args: ["--open-in-background"] }],
      [{ openAtLogin: true, args: [] }],
    ]);
  });

  it("does nothing in development", () => {
    Object.assign(app, { isPackaged: false });
    try {
      const store = createStore({ launchAtLogin: true });
      expect(isLoginItemSupported()).toBe(false);
      syncLoginItemFromOs(store);
      applyLoginItem(store);
      expect(store.set).not.toHaveBeenCalled();
      expect(app.setLoginItemSettings).not.toHaveBeenCalled();
    } finally {
      Object.assign(app, { isPackaged: true });
    }
  });
});

describe("login item on Linux", () => {
  let config: string;
  const entry = (): string => join(config, "autostart", "cointmu.desktop");
  const execLine = (): string | undefined =>
    readFileSync(entry(), "utf8")
      .split("\n")
      .find((line) => line.startsWith("Exec="));

  beforeEach(() => {
    vi.clearAllMocks();
    setPlatform("linux");
    config = mkdtempSync(join(tmpdir(), "cointmu-login-"));
    vi.stubEnv("XDG_CONFIG_HOME", config);
    vi.stubEnv("APPIMAGE", "/apps/cointmu-2.0.0.AppImage");
  });
  afterEach(() => {
    setPlatform(REAL_PLATFORM);
    vi.unstubAllEnvs();
    rmSync(config, { recursive: true, force: true });
  });

  it("writes and removes the autostart entry for the AppImage", () => {
    applyLoginItem(createStore({ launchAtLogin: true }));
    expect(execLine()).toBe('Exec="/apps/cointmu-2.0.0.AppImage"');

    applyLoginItem(createStore({ launchAtLogin: false }));
    expect(existsSync(entry())).toBe(false);
  });

  it("starts the installed executable without an AppImage", () => {
    vi.stubEnv("APPIMAGE", undefined);
    applyLoginItem(createStore({ launchAtLogin: true }));
    expect(execLine()).toBe(`Exec="${process.execPath}"`);
  });

  it("does not trust the stored default: no entry means off", () => {
    const store = createStore({ launchAtLogin: true });
    syncLoginItemFromOs(store);
    expect(store.set).toHaveBeenCalledWith("general.launchAtLogin", false);
    expect(existsSync(entry())).toBe(false);
  });

  it("points an enabled entry at the file that runs now", () => {
    applyLoginItem(createStore({ launchAtLogin: true }));
    vi.stubEnv("APPIMAGE", "/moved/cointmu.AppImage");

    const store = createStore({});
    syncLoginItemFromOs(store);

    expect(execLine()).toBe('Exec="/moved/cointmu.AppImage"');
    expect(store.set).toHaveBeenCalledWith("general.launchAtLogin", true);
  });

  it("follows an AppImage that an update renamed, only when it is on", () => {
    repointLoginItem("/apps/cointmu-2.1.0.AppImage");
    expect(existsSync(entry())).toBe(false);

    applyLoginItem(createStore({ launchAtLogin: true }));
    repointLoginItem("/apps/cointmu-2.1.0.AppImage");
    expect(execLine()).toBe('Exec="/apps/cointmu-2.1.0.AppImage"');
  });

  it("takes the setting back and fails when the entry cannot be written", () => {
    writeFileSync(join(config, "autostart"), "a file, not a folder");
    const store = createStore({ launchAtLogin: true });

    expect(() => applyLoginItem(store)).toThrow();
    expect(store.set).toHaveBeenCalledWith("general.launchAtLogin", false);
    // Startup and the updater go on without it.
    expect(() => syncLoginItemFromOs(store)).not.toThrow();
    expect(() => repointLoginItem("/x")).not.toThrow();
  });
});
