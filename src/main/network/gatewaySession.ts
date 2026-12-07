import { app, session, type Session } from "electron";
import { isPinnedCertificate } from "../diagnostics/certificatePin";
import { EndpointKind, type GatewayEndpoint } from "./networkProfiles";

/** In-memory partition for gateway traffic only, so its check never affects other requests. */
export const GATEWAY_PARTITION = "cointmu-gateways";
export const CERT_VERIFY_ACCEPT = 0;
export const CERT_VERIFY_REJECT = -2;
/** Chromium's own verification result for a CA-valid certificate. */
const CHROMIUM_OK = 0;

/** The fields of Electron's certificate verify request that the check reads. */
export interface GatewayCertificateRequest {
  readonly hostname: string;
  readonly certificate: { readonly data: string };
  /** Chromium's own result: 0 when a public CA vouches for the certificate. */
  readonly errorCode: number;
}

// URL keeps IPv6 brackets; the TLS request names the bare address.
const hostOf = (origin: string): string =>
  new URL(origin).hostname.replace(/^\[|\]$/g, "");

function isAcceptedBy(
  endpoint: GatewayEndpoint,
  request: GatewayCertificateRequest,
): boolean {
  const isPinned = isPinnedCertificate(
    { hostname: request.hostname, certificatePem: request.certificate.data },
    { host: request.hostname, pins: endpoint.pins },
  );
  // N4: an internal gateway is trusted by its pin alone (self-signed).
  if (endpoint.kind === EndpointKind.INTERNAL) return isPinned;
  // A public gateway needs a CA-valid certificate; its pins are optional.
  return (
    request.errorCode === CHROMIUM_OK &&
    (endpoint.pins.length === 0 || isPinned)
  );
}

/**
 * The gateway session's certificate check (design 1.1): only the profile's
 * gateway hosts are accepted, internal ones by SPKI pin, public ones by CA
 * and their pins if any.
 * @param request - Host and certificate of the TLS connection.
 * @param endpoints - The profile's gateways.
 * @returns CERT_VERIFY_ACCEPT or CERT_VERIFY_REJECT.
 */
export function verifyGatewayCertificate(
  request: GatewayCertificateRequest,
  endpoints: readonly GatewayEndpoint[],
): number {
  const isAccepted = endpoints.some(
    (endpoint) =>
      (hostOf(endpoint.rpcUrl) === request.hostname ||
        hostOf(endpoint.beaconUrl) === request.hostname) &&
      isAcceptedBy(endpoint, request),
  );
  return isAccepted ? CERT_VERIFY_ACCEPT : CERT_VERIFY_REJECT;
}

/**
 * A fetch through the pinned gateway session, built on first use. A pin
 * failure rejects like any network error, so the selector fails over.
 * @param endpoints - The profile's gateways; the session checks against them.
 * @returns The fetch every gateway call uses.
 */
export function makeGatewayFetch(
  endpoints: readonly GatewayEndpoint[],
): typeof fetch {
  let gatewaySession: Session | null = null;
  const getSession = (): Session => {
    if (gatewaySession !== null) return gatewaySession;
    gatewaySession = session.fromPartition(GATEWAY_PARTITION);
    gatewaySession.setCertificateVerifyProc((request, callback) => {
      callback(verifyGatewayCertificate(request, endpoints));
    });
    return gatewaySession;
  };
  return async (input, init) => {
    await app.whenReady();
    const url = input instanceof URL ? input.href : input;
    return getSession().fetch(url, init);
  };
}
