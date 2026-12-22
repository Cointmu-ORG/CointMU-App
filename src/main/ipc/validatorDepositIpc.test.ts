import { ipcMain } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VALIDATOR_DEPOSIT_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import { WithdrawalKind } from "../../bridge/validator-deposit";
import type { DepositSession } from "../validatorDeposit/depositSession";
import { ValidatorKeyError } from "../validatorKeys/validatorKeyError";
import { registerValidatorDepositHandlers } from "./validatorDepositIpc";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

describe("validator deposit IPC", () => {
  const handlers = new Map<string, Handler>();
  const session = {
    state: vi.fn<DepositSession["state"]>(async () => "not-sent"),
    prepare: vi.fn<DepositSession["prepare"]>(),
    submit: vi.fn<DepositSession["submit"]>(async () => "0xhash"),
    cancel: vi.fn(),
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
    registerValidatorDepositHandlers(session);
  });

  it("registers exactly the enum commands", () => {
    expect([...handlers.keys()].sort()).toEqual(Object.values(CHANNELS).sort());
  });

  it("passes the enum and the signed transaction on", async () => {
    await call(CHANNELS.PREPARE, WithdrawalKind.COMPOUNDING);
    const sent = await call(CHANNELS.SUBMIT, "0x02f8");

    expect(session.prepare).toHaveBeenCalledWith("0x02");
    expect(session.submit).toHaveBeenCalledWith("0x02f8");
    expect(sent).toEqual({ ok: true, value: "0xhash" });
  });

  it("answers a refusal with its code and logs the reason", async () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    session.submit.mockRejectedValueOnce(
      new ValidatorKeyError("BROADCAST_FAILED", "underpriced"),
    );

    expect(await call(CHANNELS.SUBMIT, "0x02")).toEqual({
      ok: false,
      code: "BROADCAST_FAILED",
    });
    expect(JSON.stringify(warn.mock.calls)).toContain("underpriced");
    warn.mockRestore();
  });

  it.each([
    [CHANNELS.GET_STATE, ["0xab"]],
    [CHANNELS.PREPARE, []],
    [CHANNELS.PREPARE, ["0x00"]],
    [CHANNELS.PREPARE, [{ kind: "0x01" }]],
    [CHANNELS.PREPARE, ["0x01", "0x1111111111111111111111111111111111111111"]],
    [CHANNELS.SUBMIT, [null]],
    [CHANNELS.SUBMIT, ["not hex"]],
    [CHANNELS.SUBMIT, [`0x${"00".repeat(2049)}`]],
    [CHANNELS.SUBMIT, ["0x02", "extra"]],
  ])("refuses malformed arguments of %s", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow(TypeError);
    expect(session.prepare).not.toHaveBeenCalled();
    expect(session.submit).not.toHaveBeenCalled();
  });

  it("cancels at once, also while a submit waits", async () => {
    session.submit.mockReturnValueOnce(new Promise(() => {}));
    void call(CHANNELS.SUBMIT, "0x02");

    expect(await call(CHANNELS.CANCEL)).toEqual({ ok: true, value: undefined });
    expect(session.cancel).toHaveBeenCalledOnce();
  });
});
