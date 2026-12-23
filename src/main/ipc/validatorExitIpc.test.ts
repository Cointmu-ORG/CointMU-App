import { ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VALIDATOR_EXIT_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import type { AppExit } from "../validatorExit/appExit";
import { ValidatorKeyError } from "../validatorKeys/validatorKeyError";
import { registerValidatorExitHandlers } from "./validatorExitIpc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

describe("validator exit IPC", () => {
  const handlers = new Map<string, Handler>();
  const exit = {
    submitKey: vi.fn<AppExit["submitKey"]>(async () => {}),
    wallet: {
      prepare: vi.fn<AppExit["wallet"]["prepare"]>(),
      submit: vi.fn<AppExit["wallet"]["submit"]>(async () => "0xhash"),
      cancel: vi.fn(),
    },
  };
  const call = (channel: string, ...args: unknown[]): Promise<unknown> => {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`${channel} is not registered`);
    return handler(null, ...args);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    handlers.clear();
    vi.mocked(ipcMain.handle).mockImplementation((channel, handler) => {
      handlers.set(channel, handler as Handler);
    });
    registerValidatorExitHandlers(exit);
  });

  it("registers exactly the exit commands", () => {
    expect([...handlers.keys()].sort()).toEqual(Object.values(CHANNELS).sort());
  });

  it("passes the index and the signed transaction on", async () => {
    await call(CHANNELS.SUBMIT, "77");
    await call(CHANNELS.WALLET_PREPARE, "0");
    const sent = await call(CHANNELS.WALLET_SUBMIT, "0x02f8");
    await call(CHANNELS.WALLET_CANCEL);

    expect(exit.submitKey).toHaveBeenCalledWith("77");
    expect(exit.wallet.prepare).toHaveBeenCalledWith("0");
    expect(exit.wallet.submit).toHaveBeenCalledWith("0x02f8");
    expect(sent).toEqual({ ok: true, value: "0xhash" });
    expect(exit.wallet.cancel).toHaveBeenCalledOnce();
  });

  it("answers a refusal with its code and logs the reason", async () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    exit.submitKey.mockRejectedValueOnce(
      new ValidatorKeyError("EXIT_TOO_EARLY", "first exit epoch 356"),
    );

    expect(await call(CHANNELS.SUBMIT, "77")).toEqual({
      ok: false,
      code: "EXIT_TOO_EARLY",
    });
    expect(JSON.stringify(warn.mock.calls)).toContain("356");
    warn.mockRestore();
  });

  it.each([
    [CHANNELS.SUBMIT, []],
    [CHANNELS.SUBMIT, [77]],
    [CHANNELS.SUBMIT, ["077"]],
    [CHANNELS.SUBMIT, ["77?x=1"]],
    [CHANNELS.SUBMIT, [`0x${"ab".repeat(48)}`]],
    [CHANNELS.SUBMIT, ["77", "extra"]],
    [CHANNELS.WALLET_PREPARE, ["-1"]],
    [CHANNELS.WALLET_PREPARE, ["1".repeat(14)]],
    [CHANNELS.WALLET_SUBMIT, ["not hex"]],
  ])("refuses malformed arguments of %s: %j", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow(TypeError);
    expect(exit.submitKey).not.toHaveBeenCalled();
    expect(exit.wallet.prepare).not.toHaveBeenCalled();
    expect(exit.wallet.submit).not.toHaveBeenCalled();
  });
});
