import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TLSSocket } from "node:tls";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  CHROMIUM_AUTHORITY_INVALID,
  endpointFor,
  LOCAL_HOST,
  makeSelfSignedCert,
  type TestCert,
} from "./gatewaySession.fixtures";
import { EndpointKind, type GatewayEndpoint } from "./networkProfiles";

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({
  app: { whenReady: () => Promise.resolve() },
  session: { fromPartition: vi.fn() },
}));

const { CERT_VERIFY_ACCEPT, verifyGatewayCertificate } =
  await import("./gatewaySession");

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
