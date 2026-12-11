import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  CHROMIUM_AUTHORITY_INVALID,
  CHROMIUM_OK,
  endpointFor,
  impostorPin,
  LOCAL_HOST,
  makeSelfSignedCert,
  type TestCert,
  type VerifyProc,
} from "./gatewaySession.fixtures";
import { EndpointKind, type GatewayEndpoint } from "./networkProfiles";

const fake = vi.hoisted(() => ({
  verifyProc: null as VerifyProc | null,
  fetch: vi.fn(),
  fromPartition: vi.fn(),
}));

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({
  app: { whenReady: () => Promise.resolve() },
  session: { fromPartition: fake.fromPartition },
}));

const {
  CERT_VERIFY_ACCEPT,
  CERT_VERIFY_REJECT,
  GATEWAY_PARTITION,
  makeGatewayFetch,
  verifyGatewayCertificate,
} = await import("./gatewaySession");

describe("verifyGatewayCertificate", () => {
  let cert: TestCert;
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "cointmu-gw-pin-"));
    cert = makeSelfSignedCert(dir, "gateway");
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const ask = (
    hostname: string,
    endpoints: GatewayEndpoint[],
    errorCode = CHROMIUM_AUTHORITY_INVALID,
  ) =>
    verifyGatewayCertificate(
      { hostname, certificate: { data: cert.pem }, errorCode },
      endpoints,
    );

  it("rejects a host that is no gateway of the profile", () => {
    expect(ask("192.0.2.9", [endpointFor(8545, [cert.pin])])).toBe(
      CERT_VERIFY_REJECT,
    );
  });

  it("accepts a public endpoint with a CA-valid certificate and no pins", () => {
    const endpoints = [endpointFor(8545, [], EndpointKind.PUBLIC)];

    expect(ask(LOCAL_HOST, endpoints, CHROMIUM_OK)).toBe(CERT_VERIFY_ACCEPT);
  });

  it("rejects a public endpoint with a CA-valid certificate but another key than its pins", () => {
    const endpoints = [endpointFor(8545, [impostorPin()], EndpointKind.PUBLIC)];

    expect(ask(LOCAL_HOST, endpoints, CHROMIUM_OK)).toBe(CERT_VERIFY_REJECT);
  });

  it("matches the beacon origin's host too", () => {
    const endpoint = {
      ...endpointFor(8545, [cert.pin]),
      rpcUrl: "https://192.0.2.1:8545",
    };

    expect(ask(LOCAL_HOST, [endpoint])).toBe(CERT_VERIFY_ACCEPT);
  });
});

describe("makeGatewayFetch", () => {
  beforeEach(() => {
    fake.verifyProc = null;
    fake.fetch.mockReset().mockResolvedValue(new Response("ok"));
    fake.fromPartition.mockReset().mockReturnValue({
      setCertificateVerifyProc: (proc: VerifyProc) => {
        fake.verifyProc = proc;
      },
      fetch: fake.fetch,
    });
  });

  it("sends requests through the gateway partition with the verify proc installed", async () => {
    const endpoints = [endpointFor(8545, [impostorPin()])];
    const gatewayFetch = makeGatewayFetch(endpoints);
    const url = `https://${LOCAL_HOST}:8545`;

    const response = await gatewayFetch(url, { method: "POST" });

    expect(await response.text()).toBe("ok");
    expect(fake.fromPartition).toHaveBeenCalledWith(GATEWAY_PARTITION);
    expect(fake.fetch).toHaveBeenCalledWith(url, { method: "POST" });
    let result = Number.NaN;
    fake.verifyProc?.(
      {
        hostname: "192.0.2.9",
        certificate: { data: "" },
        errorCode: CHROMIUM_OK,
      },
      (code) => (result = code),
    );
    expect(result).toBe(CERT_VERIFY_REJECT);
  });

  it("builds the session once for every request", async () => {
    const gatewayFetch = makeGatewayFetch([endpointFor(8545, [impostorPin()])]);

    await gatewayFetch("https://127.0.0.1:8545");
    await gatewayFetch("https://127.0.0.1:8545");

    expect(fake.fromPartition).toHaveBeenCalledTimes(1);
  });
});
