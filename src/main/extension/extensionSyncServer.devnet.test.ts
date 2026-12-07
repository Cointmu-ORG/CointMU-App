import { createConnection, createServer, type AddressInfo } from "node:net";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  ipcMain: { on: vi.fn(), removeAllListeners: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { ipcMain, type BrowserWindow } from "electron";
import { setActiveProfile } from "../network/activeNetwork";
import { DEVNET, MAINNET } from "../network/networkProfiles";

const LISTEN_WAIT_MS = 2_000;
const RETRY_MS = 20;

type SyncServerModule = typeof import("./extensionSyncServer");
let syncServer: SyncServerModule;
let port = 0;
let running: { close: () => void } | null = null;

/** @returns A TCP port that was free a moment ago. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port: free } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return free;
}

/** @returns True when something accepts a TCP connection on the port. */
function isListening(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

/** Retries until the port listens or LISTEN_WAIT_MS passes. */
async function isListeningSoon(): Promise<boolean> {
  const deadline = Date.now() + LISTEN_WAIT_MS;
  while (Date.now() < deadline) {
    if (await isListening()) return true;
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
  return false;
}

function start(): void {
  const store = { get: vi.fn(), set: vi.fn() };
  running = syncServer.startExtensionSyncServer(
    store,
    8585,
    {} as BrowserWindow,
  );
}

beforeAll(async () => {
  port = await freePort();
  // The module reads the port at load time.
  vi.stubEnv("ELECTRON_WS_PORT", String(port));
  syncServer = await import("./extensionSyncServer");
});

afterEach(() => {
  running?.close();
  running = null;
  setActiveProfile({ ...MAINNET, endpoints: [] });
  vi.mocked(ipcMain.on).mockClear();
});

describe("extension sync server", () => {
  it("listens outside devnet mode", async () => {
    start();

    expect(await isListeningSoon()).toBe(true);
  });

  it("does not listen in devnet mode, so the extension gets no devnet data", async () => {
    // A QA build: the devnet profile, and no dev-run env endpoint.
    setActiveProfile({ ...DEVNET, endpoints: [] });

    start();

    expect(await isListeningSoon()).toBe(false);
    expect(ipcMain.on).not.toHaveBeenCalled();
  });
});
