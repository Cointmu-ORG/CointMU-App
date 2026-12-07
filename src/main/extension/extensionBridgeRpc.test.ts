import { afterEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { handleBridgeRpc, rejectBridgeRpcMethod } from "./extensionBridgeRpc";
import { createEndpointSelector } from "../network/endpointSelector";
import { createFakeGateway } from "../network/fakeGateway.fixtures";
import { probeExecution } from "../network/gatewayProbe";
import { setGatewaySelector } from "../network/gatewayRpc";

const LOCAL_GETH_PORT = 8545;
const GATEWAY_CHAIN_ID = 19129;

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({ BrowserWindow: { getAllWindows: vi.fn() } }));

const EIP1193_UNSUPPORTED_METHOD = 4200;

describe("rejectBridgeRpcMethod", () => {
  it.each(["eth_accounts", "eth_requestAccounts", "eth_call", "net_version"])(
    "allows %s",
    (method) => {
      expect(rejectBridgeRpcMethod(method)).toBeNull();
    },
  );

  it.each(["miner_setEtherbase", "admin_startWS", "personal_newAccount"])(
    "refuses node control method %s with 4200",
    (method) => {
      expect(rejectBridgeRpcMethod(method)).toEqual({
        error: {
          code: EIP1193_UNSUPPORTED_METHOD,
          message: `${method} is not available through the CointMU desktop bridge.`,
        },
      });
    },
  );

  it("explains that desktop mode cannot sign yet", () => {
    const rejection = rejectBridgeRpcMethod("eth_sendTransaction");
    expect(rejection).toHaveProperty("error.code", EIP1193_UNSUPPORTED_METHOD);
    expect(rejection).toHaveProperty(
      "error.message",
      expect.stringContaining("standalone mode"),
    );
  });
});

describe("handleBridgeRpc in light mode", () => {
  afterEach(() => {
    setGatewaySelector(null);
    vi.unstubAllGlobals();
  });

  function bridge(): {
    send: (method: string) => Promise<Record<string, unknown>>;
    gateway: ReturnType<typeof createFakeGateway>;
    fetchFn: ReturnType<typeof vi.fn>;
  } {
    const gateway = createFakeGateway({ chainId: GATEWAY_CHAIN_ID });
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
        probeExecution: (endpoint) =>
          probeExecution(endpoint, GATEWAY_CHAIN_ID),
        probeBeacon: () => Promise.resolve({ isOk: true }),
        now: () => 0,
      }),
    );
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);
    const send = async (method: string): Promise<Record<string, unknown>> => {
      const sent: string[] = [];
      const socket = { send: (data: string) => sent.push(data) };
      await handleBridgeRpc(
        socket as unknown as WebSocket,
        {
          id: 1,
          method,
          params: ["0x1111111111111111111111111111111111111111"],
        },
        { get: () => undefined },
        LOCAL_GETH_PORT,
      );
      return JSON.parse(sent[0] ?? "{}") as Record<string, unknown>;
    };
    return { send, gateway, fetchFn };
  }

  it("forwards through the gateway, never the local port", async () => {
    const { send, gateway, fetchFn } = bridge();

    const reply = await send("eth_blockNumber");

    expect(reply).toHaveProperty("result", "0x3e8");
    expect(gateway.state.rpcCalls).toContain("eth_blockNumber");
    const localCalls = fetchFn.mock.calls.filter(([url]) =>
      String(url).startsWith("http://127.0.0.1:"),
    );
    expect(localCalls).toEqual([]);
  });

  it("still refuses a disallowed method before any call", async () => {
    const { send, gateway, fetchFn } = bridge();

    const reply = await send("admin_peers");

    expect(reply).toHaveProperty("error.code", EIP1193_UNSUPPORTED_METHOD);
    expect(gateway.state.rpcCalls).not.toContain("admin_peers");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("answers an error, not the local port, when no selector runs", async () => {
    const { send, fetchFn } = bridge();
    setGatewaySelector(null);

    const reply = await send("eth_blockNumber");

    expect(reply).toHaveProperty("error");
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
