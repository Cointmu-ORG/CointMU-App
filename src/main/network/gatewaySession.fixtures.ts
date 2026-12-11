// Test-only: self-signed certificates and gateway endpoints for the gateway
// session tests.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spkiSha256 } from "../diagnostics/certificatePin";
import { EndpointKind, type GatewayEndpoint } from "./networkProfiles";

export type VerifyRequest = {
  hostname: string;
  certificate: { data: string };
  errorCode: number;
};
export type VerifyProc = (
  request: VerifyRequest,
  callback: (result: number) => void,
) => void;

export const LOCAL_HOST = "127.0.0.1";
export const CHROMIUM_OK = 0;
export const CHROMIUM_AUTHORITY_INVALID = -202;

export interface TestCert {
  readonly pem: string;
  readonly key: string;
  readonly pin: string;
}

/** A fresh self-signed certificate made by openssl, as a gateway would serve. */
export function makeSelfSignedCert(dir: string, name: string): TestCert {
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

export const endpointFor = (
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

export function impostorPin(): string {
  return Buffer.alloc(32, 7).toString("base64");
}
