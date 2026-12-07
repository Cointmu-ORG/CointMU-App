import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, request, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TLSSocket } from "node:tls";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { spkiSha256 } from "../diagnostics/certificatePin";
import { EndpointKind, type GatewayEndpoint } from "./networkProfiles";

type VerifyRequest = {
  hostname: string;
  certificate: { data: string };
  errorCode: number;
};
type VerifyProc = (
  request: VerifyRequest,
  callback: (result: number) => void,
) => void;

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

const LOCAL_HOST = "127.0.0.1";
const CHROMIUM_OK = 0;
const CHROMIUM_AUTHORITY_INVALID = -202;

interface TestCert {
  readonly pem: string;
  readonly key: string;
  readonly pin: string;
}

/** A fresh self-signed certificate made by openssl, as a gateway would serve. */
function makeSelfSignedCert(dir: string, name: string): TestCert {
  const keyPath = join(dir, `${name}.key`);
  const certPath = join(dir, `${name}.pem`);
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
      "-nodes",
      "-days",
      "1",
      "-subj",
      `/CN=${LOCAL_HOST}`,
      // Node checks an IP host against the subjectAltName, not the CN.
      "-addext",
      `subjectAltName=IP:${LOCAL_HOST}`,
      "-keyout",
      keyPath,
      "-out",
      certPath,
    ],
    { stdio: "ignore" },
  );
  const pem = readFileSync(certPath, "utf8");
  return { pem, key: readFileSync(keyPath, "utf8"), pin: spkiSha256(pem) };
}

function startTlsServer(cert: TestCert): Promise<Server> {
  const server = createServer(
    { cert: cert.pem, key: cert.key },
    (_req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x4ab9" }));
    },
  );
  return new Promise((resolve) =>
    server.listen(0, LOCAL_HOST, () => resolve(server)),
  );
}

const portOf = (server: Server): number =>
  (server.address() as AddressInfo).port;

const endpointFor = (
  port: number,
  pins: string[],
  kind: EndpointKind = EndpointKind.INTERNAL,
): GatewayEndpoint => ({
  id: "gw-test",
  kind,
  rpcUrl: `https://${LOCAL_HOST}:${port}`,
  beaconUrl: `https://${LOCAL_HOST}:${port}`,
  pins,
});

/**
 * Does what the Electron session does: a real TLS handshake, then the verify
 * proc decides on the certificate the server really presented. The request
 * goes out only when the proc accepts.
 *
 * Node's own validation stays on: it trusts the test certificates through
 * `ca`, so the handshake completes and the pin check is what tells the
 * gateway from the impostor. Chromium would not trust a self-signed
 * certificate, so the proc is told so (CHROMIUM_AUTHORITY_INVALID).
 * @param url - The local server.
 * @param endpoints - The profile's gateways for the verify proc.
 * @param trustedPems - The test certificates Node may accept.
 */
function fetchThroughVerifier(
  url: string,
  endpoints: readonly GatewayEndpoint[],
  trustedPems: readonly string[],
): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      { method: "POST", ca: [...trustedPems], agent: false },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve(body));
      },
    );
    req.on("socket", (socket) => {
      socket.on("secureConnect", () => {
        const tlsSocket = socket as TLSSocket;
        const der = tlsSocket.getPeerCertificate().raw;
        const pem = `-----BEGIN CERTIFICATE-----\n${der.toString("base64")}\n-----END CERTIFICATE-----\n`;
        const result = verifyGatewayCertificate(
          {
            hostname: new URL(url).hostname,
            certificate: { data: pem },
            errorCode: CHROMIUM_AUTHORITY_INVALID,
          },
          endpoints,
        );
        if (result !== CERT_VERIFY_ACCEPT)
          req.destroy(new Error("certificate rejected"));
      });
    });
    req.on("error", reject);
    req.end("{}");
  });
}

describe("gateway certificate pinning against a local TLS server", () => {
  let dir: string;
  let gatewayCert: TestCert;
  let impostorCert: TestCert;
  let gateway: Server;
  let impostor: Server;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "cointmu-gw-tls-"));
    gatewayCert = makeSelfSignedCert(dir, "gateway");
    impostorCert = makeSelfSignedCert(dir, "impostor");
    gateway = await startTlsServer(gatewayCert);
    impostor = await startTlsServer(impostorCert);
  });

  const trusted = (): string[] => [gatewayCert.pem, impostorCert.pem];

  afterAll(() => {
    gateway.close();
    impostor.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("talks to an internal gateway whose self-signed key is pinned", async () => {
    const url = `https://${LOCAL_HOST}:${portOf(gateway)}`;

    const body = await fetchThroughVerifier(
      url,
      [endpointFor(portOf(gateway), [gatewayCert.pin])],
      trusted(),
    );

    expect(JSON.parse(body)).toMatchObject({ result: "0x4ab9" });
  });

  it("refuses a server on the gateway's address with another key", async () => {
    const url = `https://${LOCAL_HOST}:${portOf(impostor)}`;

    await expect(
      fetchThroughVerifier(
        url,
        [endpointFor(portOf(impostor), [gatewayCert.pin])],
        trusted(),
      ),
    ).rejects.toThrow("certificate rejected");
  });

  it("refuses a self-signed public endpoint even when its key is pinned", async () => {
    const url = `https://${LOCAL_HOST}:${portOf(gateway)}`;
    const endpoints = [
      endpointFor(portOf(gateway), [gatewayCert.pin], EndpointKind.PUBLIC),
    ];

    await expect(
      fetchThroughVerifier(url, endpoints, trusted()),
    ).rejects.toThrow("certificate rejected");
  });
});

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
    expect(ask("10.0.0.9", [endpointFor(8545, [cert.pin])])).toBe(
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
      rpcUrl: "https://10.0.0.1:8545",
    };

    expect(ask(LOCAL_HOST, [endpoint])).toBe(CERT_VERIFY_ACCEPT);
  });
});

function impostorPin(): string {
  return Buffer.alloc(32, 7).toString("base64");
}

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
        hostname: "10.0.0.9",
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
