import { describe, expect, it, vi } from "vitest";
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { registerRendererRpcHandler, rejectRendererRpc } from "./rendererRpc";

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

describe("rejectRendererRpc", () => {
  it("accepts an allowed method with array params", () => {
    expect(rejectRendererRpc("eth_blockNumber", [])).toBeNull();
    expect(rejectRendererRpc("miner_setEtherbase", ["0x01"])).toBeNull();
  });

  it.each([
    ["a non-string method", 42, []],
    ["object params", "eth_call", { to: "0x" }],
    ["missing params", "eth_call", undefined],
  ])("rejects %s as invalid", (_label, method, params) => {
    expect(rejectRendererRpc(method, params)).toHaveProperty(
      "error.code",
      -32602,
    );
  });

  it.each(["admin_startWS", "personal_newAccount", "eth_sign"])(
    "refuses %s",
    (method) => {
      expect(rejectRendererRpc(method, [])).toHaveProperty(
        "error.code",
        -32601,
      );
    },
  );
});

describe("registerRendererRpcHandler", () => {
  // The test build sets no server list, as a build without LEGACY_RPC_URLS.
  it("answers with an error envelope when no CointMU server answers", async () => {
    registerRendererRpcHandler(() => 0);
    const [[channel, handler]] = vi.mocked(ipcMain.handle).mock.calls;

    const envelope = await handler(
      {} as IpcMainInvokeEvent,
      "eth_blockNumber",
      [],
    );

    expect(channel).toBe("rpc:call");
    expect(envelope).toHaveProperty("error.message");
    expect(
      String((envelope as { error: { message: string } }).error.message),
    ).toMatch(/no CointMU server answered/);
  });
});
