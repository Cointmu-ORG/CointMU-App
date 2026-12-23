import { ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VALIDATOR_RUN_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import {
  HoldReason,
  KeyOrigin,
  SlashingProtection,
  ValidatorKeyState,
  ValidatorRunState,
} from "../../bridge/validator-keys";
import {
  readHoldReason,
  readKeyState,
  readLastRunEndMs,
  setKeyStates,
  setLastRunEndMs,
  writeKeyRecord,
} from "../validatorKeys/keyRecord";
import { registerValidatorRunStateHandlers } from "./validatorRunStateIpc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

const MINE = `0x${"ab".repeat(48)}`;

describe("validator run state IPC", () => {
  let handlers: Map<string, Handler>;
  let data: Map<string, unknown>;
  const store = {
    get: (key: string) => data.get(key),
    set: (key: string, value: unknown) => data.set(key, value),
  };
  const watch = {
    poll: vi.fn(async () => undefined),
    current: () => ValidatorRunState.BLOCKED,
  };

  const call = (channel: string, ...args: unknown[]): Promise<unknown> => {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`${channel} is not registered`);
    return handler(null, ...args);
  };

  beforeEach(() => {
    data = new Map();
    handlers = new Map();
    vi.mocked(ipcMain.handle).mockImplementation((channel, handler) => {
      handlers.set(channel, handler as Handler);
    });
    writeKeyRecord(store, {
      pubkey: MINE,
      origin: KeyOrigin.CREATED,
      createdAtMs: 0,
      slashingProtection: SlashingProtection.NEW_KEY,
      signingNotBeforeEpoch: null,
      passwordStorage: "file",
      encryptedPassword: null,
    });
    watch.poll.mockClear();
    registerValidatorRunStateHandlers({
      store,
      watch,
      takeSleepMs: () => 90_000,
    });
  });

  it("hands the sleep over and takes no argument", async () => {
    expect(await call(CHANNELS.TAKE_SLEEP_MS)).toBe(90_000);
    expect(() => call(CHANNELS.TAKE_SLEEP_MS, "x")).toThrow(TypeError);
  });

  it("registers exactly the run state commands", () => {
    expect([...handlers.keys()].sort()).toEqual(
      [
        CHANNELS.CONFIRM_OTHER_STOPPED,
        CHANNELS.GET_RUN_STATE,
        CHANNELS.TAKE_SLEEP_MS,
      ].sort(),
    );
  });

  it("answers the current run state and takes no argument", async () => {
    expect(await call(CHANNELS.GET_RUN_STATE)).toBe(ValidatorRunState.BLOCKED);
    await expect(call(CHANNELS.GET_RUN_STATE, "x")).rejects.toThrow(TypeError);
  });

  it("holds a blocked key once the user stopped the other one (L8)", async () => {
    setKeyStates(store, [MINE], ValidatorKeyState.BLOCKED);
    setLastRunEndMs(store, [MINE], 777);

    expect(await call(CHANNELS.CONFIRM_OTHER_STOPPED)).toEqual({
      ok: true,
      value: undefined,
    });

    expect(readKeyState(store, MINE)).toBe(ValidatorKeyState.HELD);
    expect(readHoldReason(store, MINE)).toBe(HoldReason.RECHECK);
    expect(readLastRunEndMs(store, MINE)).toBe(777);
    expect(watch.poll).toHaveBeenCalledOnce();
  });

  it.each([
    ValidatorKeyState.ACTIVE_HERE,
    ValidatorKeyState.MOVED_OUT,
    ValidatorKeyState.EXITED,
  ])("leaves a %s key alone", async (state) => {
    setKeyStates(store, [MINE], state);

    await call(CHANNELS.CONFIRM_OTHER_STOPPED);

    expect(readKeyState(store, MINE)).toBe(state);
  });
});
