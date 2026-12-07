import { afterEach, describe, expect, it, vi } from "vitest";
import { setDevnetConfig } from "../../network/devnetConfig";
import { callGethRpcRaw, nodeHttpUrl } from "./rpcUtils";

const DEVNET = {
  rpcUrl: "http://10.0.0.7:8586",
  beaconUrl: "http://10.0.0.7:8587",
};

afterEach(() => {
  setDevnetConfig(null);
  vi.unstubAllGlobals();
});

describe("node RPC endpoint", () => {
  it("is the local geth outside devnet mode", () => {
    expect(nodeHttpUrl(8585)).toBe("http://127.0.0.1:8585");
  });

  it("is the devnet RPC from the env in devnet mode", () => {
    setDevnetConfig(DEVNET);

    expect(nodeHttpUrl(8585)).toBe(DEVNET.rpcUrl);
  });

  it("sends every HTTP call to the devnet in devnet mode", async () => {
    setDevnetConfig(DEVNET);
    const fetchFn = vi.fn(async () =>
      Response.json({ jsonrpc: "2.0", id: 1, result: "0x4ab9" }),
    );
    vi.stubGlobal("fetch", fetchFn);

    const envelope = await callGethRpcRaw(8585, "eth_chainId");

    expect(envelope).toEqual({ result: "0x4ab9" });
    expect(fetchFn).toHaveBeenCalledWith(DEVNET.rpcUrl, expect.anything());
  });

  it("never sends admin or miner calls to the devnet", async () => {
    setDevnetConfig(DEVNET);
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);

    const envelope = await callGethRpcRaw(8585, "miner_start", [1]);

    expect(envelope).toHaveProperty("error");
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
