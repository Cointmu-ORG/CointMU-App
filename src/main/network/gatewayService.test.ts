import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeGateway } from "./fakeGateway.fixtures";
import { GatewayState } from "./endpointSelector";
import { DEVNET, EndpointKind, type NetworkProfile } from "./networkProfiles";

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({
  app: { whenReady: () => Promise.resolve() },
  session: { fromPartition: vi.fn() },
}));

const { getGatewaySelector } = await import("./gatewayRpc");
const {
  PROBE_INTERVAL_MS,
  routedEndpoints,
  startGatewayService,
  DEV_RUN_ENDPOINT_ID,
} = await import("./gatewayService");

const PIN = Buffer.alloc(32, 1).toString("base64");
const QA_PROFILE: NetworkProfile = {
  ...DEVNET,
  endpoints: [
    {
      id: "gw-1",
      kind: EndpointKind.INTERNAL,
      rpcUrl: "https://gw1.test",
      beaconUrl: "https://gw1.test:5052",
      pins: [PIN],
    },
  ],
};

describe("routedEndpoints", () => {
  it("routes a dev run to its env endpoint over plain fetch", () => {
    const dev = {
      rpcUrl: "http://devnet.test:8545",
      beaconUrl: "http://devnet.test:5052",
    };

    const [endpoint, ...rest] = routedEndpoints(QA_PROFILE, dev);

    expect(rest).toEqual([]);
    expect(endpoint).toMatchObject({ id: DEV_RUN_ENDPOINT_ID, ...dev });
  });

  it("routes a QA build to the profile's gateways through the pinned session", () => {
    const [endpoint] = routedEndpoints(QA_PROFILE, null);

    expect(endpoint).toMatchObject({
      id: "gw-1",
      rpcUrl: "https://gw1.test",
      beaconUrl: "https://gw1.test:5052",
    });
    expect(endpoint.fetch).not.toBe(globalThis.fetch);
  });
});

describe("startGatewayService", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function start(chainId = DEVNET.chainId) {
    const gateway = createFakeGateway({ chainId });
    const reportChainFailure = vi.fn();
    const service = startGatewayService({
      endpoints: [
        {
          id: "gw-1",
          rpcUrl: "https://gw1.test",
          beaconUrl: "https://gw1.test",
          fetch: gateway.fetch,
        },
      ],
      chainId: DEVNET.chainId,
      chainParams: null,
      reportChainFailure,
    });
    const chainChecks = () =>
      gateway.state.rpcCalls.filter((m) => m === "eth_chainId").length;
    return { service, reportChainFailure, chainChecks };
  }

  it("probes at start and again every 60 s", async () => {
    const { service, chainChecks } = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(chainChecks()).toBe(1);
    expect(service.selector.status().state).toBe(GatewayState.CONNECTED);

    await vi.advanceTimersByTimeAsync(PROBE_INTERVAL_MS);

    expect(chainChecks()).toBe(2);
    service.stop();
  });

  it("compares the finalized block of two gateways after a probe round", async () => {
    const endpoint = (id: string, finalizedHash: string) => ({
      id,
      rpcUrl: `https://${id}.test`,
      beaconUrl: `https://${id}.test`,
      fetch: createFakeGateway({ chainId: DEVNET.chainId, finalizedHash })
        .fetch,
    });
    const service = startGatewayService({
      endpoints: [
        endpoint("gw-1", `0x${"0f".repeat(32)}`),
        endpoint("gw-2", `0x${"ee".repeat(32)}`),
      ],
      chainId: DEVNET.chainId,
      chainParams: null,
      reportChainFailure: vi.fn(),
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(service.selector.status().mismatch?.kind).toBe("finalized-block");
    service.stop();
  });

  it("makes its selector the one gateway calls use, until stopped", async () => {
    const { service } = start();

    expect(getGatewaySelector()).toBe(service.selector);
    service.stop();
    expect(getGatewaySelector()).toBeNull();
  });

  it("stops probing once stopped", async () => {
    const { service, chainChecks } = start();
    await vi.advanceTimersByTimeAsync(0);
    service.stop();

    await vi.advanceTimersByTimeAsync(PROBE_INTERVAL_MS * 3);

    expect(chainChecks()).toBe(1);
  });

  it("reports a gateway that answers for another chain", async () => {
    const { service, reportChainFailure } = start(1912);
    await vi.advanceTimersByTimeAsync(0);

    expect(reportChainFailure).toHaveBeenCalledWith("gw-1");
    expect(service.selector.status().state).toBe(GatewayState.WRONG_CHAIN);
    service.stop();
  });

  it("resolves firstRound only once the first probe round has settled", async () => {
    vi.useRealTimers();
    let answer: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const gateway = createFakeGateway({ chainId: DEVNET.chainId });
    const slowFetch: typeof gateway.fetch = async (input, init) => {
      await gate;
      return gateway.fetch(input, init);
    };
    const service = startGatewayService({
      endpoints: [
        {
          id: "gw-1",
          rpcUrl: "https://gw1.test",
          beaconUrl: "https://gw1.test",
          fetch: slowFetch,
        },
      ],
      chainId: DEVNET.chainId,
      chainParams: null,
      reportChainFailure: vi.fn(),
    });
    let isSettled = false;
    void service.firstRound.then(() => {
      isSettled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(isSettled).toBe(false);

    answer();
    await service.firstRound;

    expect(isSettled).toBe(true);
    service.stop();
  });

  it("resolves firstRound when every gateway is down", async () => {
    const down = createFakeGateway({ isDown: true });
    const service = startGatewayService({
      endpoints: [
        {
          id: "gw-2",
          rpcUrl: "https://gw2.test",
          beaconUrl: "https://gw2.test",
          fetch: down.fetch,
        },
      ],
      chainId: DEVNET.chainId,
      chainParams: null,
      reportChainFailure: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(0);

    await expect(service.firstRound).resolves.toBeUndefined();
    service.stop();
  });

  it("does not report a gateway that is only unreachable", async () => {
    const { service, reportChainFailure } = start();
    service.stop();
    const down = createFakeGateway({ isDown: true });
    const other = startGatewayService({
      endpoints: [
        {
          id: "gw-2",
          rpcUrl: "https://gw2.test",
          beaconUrl: "https://gw2.test",
          fetch: down.fetch,
        },
      ],
      chainId: DEVNET.chainId,
      chainParams: null,
      reportChainFailure,
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(reportChainFailure).not.toHaveBeenCalled();
    other.stop();
  });
});
