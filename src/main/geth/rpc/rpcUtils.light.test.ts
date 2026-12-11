import { Wallet } from "ethers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getActiveProfile } from "../../network/activeNetwork";
import { setDevnetConfig } from "../../network/devnetConfig";
import { createEndpointSelector } from "../../network/endpointSelector";
import { createFakeGateway } from "../../network/fakeGateway.fixtures";
import { probeExecution } from "../../network/gatewayProbe";
import { setGatewaySelector } from "../../network/gatewayRpc";
import { callGethRpcRaw, configureGethIpcPath } from "./rpcUtils";

const PROFILE = getActiveProfile();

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
    setDevnetConfig({ rpcUrl: "http://192.0.2.7:8586", beaconUrl: "" });
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);

    await callGethRpcRaw(8545, "eth_chainId");

    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("a foreign raw tx never reaches the gateway (#188)", async () => {
    const gateway = createFakeGateway({ chainId: PROFILE.chainId });
    setGatewaySelector(
      createEndpointSelector({
        endpoints: [
          {
            id: "gw-1",
            rpcUrl: "https://gw1.test",
            beaconUrl: "https://gw1.test",
            fetch: gateway.fetch,
          },
        ],
        probeExecution: (endpoint) => probeExecution(endpoint, PROFILE.chainId),
        probeBeacon: () => Promise.resolve({ isOk: true }),
        now: () => 0,
      }),
    );
    const wallet = Wallet.createRandom();
    const sign = (chainId: number): Promise<string> =>
      wallet.signTransaction({
        type: 2,
        chainId,
        nonce: 0,
        to: wallet.address,
        gasLimit: 21_000n,
        maxFeePerGas: 1n,
        maxPriorityFeePerGas: 1n,
      });

    const foreign = await callGethRpcRaw(8545, "eth_sendRawTransaction", [
      await sign(1),
    ]);
    const own = await callGethRpcRaw(8545, "eth_sendRawTransaction", [
      await sign(PROFILE.chainId),
    ]);

    expect(foreign).toHaveProperty("error.message", "CHAIN_MISMATCH");
    expect(own).toHaveProperty("result");
    expect(gateway.state.rawTransactions).toHaveLength(1);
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
