import { afterEach, describe, expect, it, vi } from "vitest";
import { setDevnetConfig } from "../../network/devnetConfig";
import { setGatewaySelector } from "../../network/gatewayRpc";
import { callGethRpcRaw, configureGethIpcPath } from "./rpcUtils";

// getNodeMode() is light until phase 10; no mock, the real default is tested.

afterEach(() => {
  setDevnetConfig(null);
  setGatewaySelector(null);
  configureGethIpcPath(null);
  vi.unstubAllGlobals();
});

describe("node RPC in light mode", () => {
  it("never falls back to the local geth port without a selector", async () => {
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);

    const envelope = await callGethRpcRaw(8545, "eth_blockNumber");

    expect(envelope).toHaveProperty(
      "error.message",
      expect.stringContaining("No CointMU servers answer"),
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("does not use a devnet env RPC either: only the selector routes", async () => {
    setDevnetConfig({ rpcUrl: "http://10.0.0.7:8586", beaconUrl: "" });
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);

    await callGethRpcRaw(8545, "eth_chainId");

    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("refuses admin and miner calls without touching IPC", async () => {
    configureGethIpcPath("/tmp/does-not-exist.ipc");

    const envelope = await callGethRpcRaw(8545, "admin_peers");

    expect(envelope).toHaveProperty(
      "error.message",
      expect.stringContaining("not available in light mode"),
    );
  });
});
