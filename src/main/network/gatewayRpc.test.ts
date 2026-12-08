import { describe, expect, it } from "vitest";
import { createEndpointSelector } from "./endpointSelector";
import {
  createFakeGateway,
  type FakeGatewayState,
} from "./fakeGateway.fixtures";
import {
  BROADCAST_TIMEOUT_MS,
  callGatewayRpc,
  RPC_READ_TIMEOUT_MS,
  timeoutFor,
} from "./gatewayRpc";
import { probeBeacon, probeExecution } from "./gatewayProbe";

const DEVNET_CHAIN_ID = 19129;

/** Gateways a, b, c… in latency order, behind a real selector and real probes. */
async function gateways(count: number) {
  const fakes = Array.from({ length: count }, () => createFakeGateway());
  const endpoints = fakes.map((fake, index) => ({
    id: String.fromCharCode(97 + index),
    rpcUrl: `https://gw${index}.test`,
    beaconUrl: `https://gw${index}.test`,
    fetch: fake.fetch,
  }));
  let latency = 0;
  let nowMs = 0;
  const selector = createEndpointSelector({
    endpoints,
    // Fixed latencies so a is always the fastest.
    probeExecution: async (endpoint) => {
      const probe = await probeExecution(endpoint, DEVNET_CHAIN_ID);
      return probe.isOk ? { ...probe, latencyMs: ++latency } : probe;
    },
    probeBeacon: (endpoint) => probeBeacon(endpoint, DEVNET_CHAIN_ID, null),
    now: () => nowMs,
  });
  await selector.probeAll();
  const states = fakes.map((fake) => fake.state);
  states.forEach((state) => state.rpcCalls.splice(0));
  return { selector, states, setNow: (ms: number) => (nowMs = ms) };
}

const calls = (state: FakeGatewayState, method: string) =>
  state.rpcCalls.filter((m) => m === method).length;

describe("callGatewayRpc", () => {
  it("sends the call to the selected gateway", async () => {
    const { selector, states } = await gateways(2);

    const envelope = await callGatewayRpc(selector, "eth_blockNumber", []);

    expect(envelope).toEqual({ result: "0x3e8" });
    expect(calls(states[0], "eth_blockNumber")).toBe(1);
    expect(calls(states[1], "eth_blockNumber")).toBe(0);
  });

  it("retries once on the next gateway after the chain check when the first does not answer", async () => {
    const { selector, states } = await gateways(2);
    states[0].isDown = true;

    const envelope = await callGatewayRpc(selector, "eth_blockNumber", []);

    expect(envelope).toEqual({ result: "0x3e8" });
    // The connect probe (chain ID first) runs before the retried call.
    expect(states[1].rpcCalls).toEqual([
      "eth_chainId",
      "eth_syncing",
      "eth_blockNumber",
      "eth_blockNumber",
    ]);
    expect(selector.status().endpointId).toBe("b");
  });

  it("gives up after one retry, leaving the third gateway for the next call", async () => {
    const { selector, states } = await gateways(3);
    // a and b pass every probe but drop the call itself.
    states[0].unreachableMethods.push("eth_getBalance");
    states[1].unreachableMethods.push("eth_getBalance");

    const envelope = await callGatewayRpc(selector, "eth_getBalance", []);

    expect("error" in envelope).toBe(true);
    expect(calls(states[0], "eth_getBalance")).toBe(1);
    expect(calls(states[1], "eth_getBalance")).toBe(1);
    expect(calls(states[2], "eth_getBalance")).toBe(0);
    expect(await callGatewayRpc(selector, "eth_getBalance", [])).toEqual({
      result: "0x0",
    });
  });

  it("counts a good answer as the last good time", async () => {
    const { selector, setNow } = await gateways(1);
    setNow(5_000);

    await callGatewayRpc(selector, "eth_blockNumber", []);

    expect(selector.status().lastOkAtMs).toBe(5_000);
  });

  it("returns an error envelope when no gateway answers, without throwing", async () => {
    const { selector, states } = await gateways(2);
    states.forEach((state) => (state.isDown = true));

    const envelope = await callGatewayRpc(selector, "eth_blockNumber", []);

    expect(envelope).toMatchObject({
      error: { message: expect.stringContaining("CointMU servers") },
    });
  });

  it("returns a node error as it is, without failing over", async () => {
    const { selector, states } = await gateways(2);

    const envelope = await callGatewayRpc(selector, "eth_unknownMethod", []);

    expect(envelope).toEqual({ result: null });
    expect(calls(states[1], "eth_unknownMethod")).toBe(0);
  });
});

describe("timeoutFor", () => {
  it("gives a broadcast 15 s and every other call 10 s", () => {
    expect(timeoutFor("eth_sendRawTransaction")).toBe(BROADCAST_TIMEOUT_MS);
    expect(timeoutFor("eth_getBalance")).toBe(RPC_READ_TIMEOUT_MS);
  });
});
