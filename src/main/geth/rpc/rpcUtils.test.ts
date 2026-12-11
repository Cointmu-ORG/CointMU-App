import { afterEach, describe, expect, it, vi } from "vitest";
import { setDevnetConfig } from "../../network/devnetConfig";
import { createEndpointSelector } from "../../network/endpointSelector";
import { createFakeGateway } from "../../network/fakeGateway.fixtures";
import { probeExecution } from "../../network/gatewayProbe";
import { setGatewaySelector } from "../../network/gatewayRpc";
import { callGethRpcRaw, nodeHttpUrl } from "./rpcUtils";

// Full mode's routing; light mode is in rpcUtils.light.test.ts.
vi.mock("../../network/nodeMode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../network/nodeMode")>()),
  getNodeMode: () => "full",
}));

const DEVNET = {
  rpcUrl: "http://192.0.2.7:8586",
  beaconUrl: "http://192.0.2.7:8587",
};

afterEach(() => {
  setDevnetConfig(null);
  setGatewaySelector(null);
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

  it("sends HTTP calls through the gateway selector while one runs", async () => {
    const gateway = createFakeGateway();
    const selector = createEndpointSelector({
      endpoints: [
        {
          id: "gw-1",
          rpcUrl: "https://gw1.test",
          beaconUrl: "https://gw1.test",
          fetch: gateway.fetch,
        },
      ],
      probeExecution: (endpoint) => probeExecution(endpoint, 19129),
      probeBeacon: () => Promise.resolve({ isOk: true }),
      now: () => 0,
    });
    setGatewaySelector(selector);
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);

    const envelope = await callGethRpcRaw(8585, "eth_blockNumber");

    expect(envelope).toEqual({ result: "0x3e8" });
    expect(gateway.state.rpcCalls.at(-1)).toBe("eth_blockNumber");
    expect(fetchFn).not.toHaveBeenCalled();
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
