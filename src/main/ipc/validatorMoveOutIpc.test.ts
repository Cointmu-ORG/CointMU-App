import { dialog, ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VALIDATOR_MOVE_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import type { ChainParams } from "../network/networkProfiles";
import type { KeyVault } from "../validatorKeys/keyVault";
import type { MoveOutDeps } from "../validatorKeys/moveOut";
import {
  registerValidatorMoveOutHandlers,
  type ValidatorMoveOutIpcDeps,
} from "./validatorMoveOutIpc";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  dialog: { showOpenDialog: vi.fn() },
}));

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

const PARAMS = { genesisValidatorsRoot: `0x${"4c".repeat(32)}` } as ChainParams;
const REQUEST = {
  password: "a long password",
  dialogText: { title: "Where to?", filterName: "JSON" },
};

describe("validator move-out IPC", () => {
  let handlers: Map<string, Handler>;
  let params: ChainParams | null;
  let run: ReturnType<
    typeof vi.fn<(deps: MoveOutDeps, password: string) => Promise<boolean>>
  >;

  const call = (...args: unknown[]): Promise<unknown> => {
    const handler = handlers.get(CHANNELS.MOVE_OUT);
    if (!handler) throw new Error("move-out is not registered");
    return handler(null, ...args);
  };

  beforeEach(() => {
    handlers = new Map();
    vi.mocked(ipcMain.handle).mockImplementation((channel, handler) => {
      handlers.set(channel, handler as Handler);
    });
    params = PARAMS;
    run = vi.fn(
      async (deps: MoveOutDeps) => (await deps.pickFolder()) !== null,
    );
    const deps: ValidatorMoveOutIpcDeps = {
      vault: {} as KeyVault,
      chainParams: () => params,
      keymanager: () => null,
      isStarting: () => false,
      slashingDeps: (p) => ({
        nodeRoot: "/node",
        networkDir: "/chain-config",
        genesisValidatorsRoot: p.genesisValidatorsRoot,
        runNimbus: async () => undefined,
      }),
      moveOut: run,
    };
    registerValidatorMoveOutHandlers(deps);
  });

  it("moves the key out with the password and the folder the user picks", async () => {
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({
      canceled: false,
      filePaths: ["/media/usb"],
    });

    expect(await call(REQUEST)).toEqual({ ok: true, value: true });

    expect(run.mock.calls[0]?.[1]).toBe(REQUEST.password);
    expect(vi.mocked(dialog.showOpenDialog).mock.calls[0]?.[0]).toMatchObject({
      title: "Where to?",
      properties: ["openDirectory", "createDirectory"],
    });
  });

  it("answers false when the user closes the folder dialog", async () => {
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({
      canceled: true,
      filePaths: [],
    });

    expect(await call(REQUEST)).toEqual({ ok: true, value: false });
  });

  it.each([
    ["no request", []],
    ["a password that is not text", [{ ...REQUEST, password: 7 }]],
    ["a second argument", [REQUEST, "x"]],
  ])("refuses %s", async (_, args) => {
    await expect(call(...args)).rejects.toThrow(TypeError);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses on a network without chain parameters", async () => {
    params = null;

    expect(await call(REQUEST)).toEqual({
      ok: false,
      code: "UNSUPPORTED_NETWORK",
    });
  });
});
