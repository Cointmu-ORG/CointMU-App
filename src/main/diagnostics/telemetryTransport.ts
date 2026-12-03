import { app, session, type Session } from "electron";
import {
  createTransport,
  makeElectronOfflineTransport,
} from "@sentry/electron/main";
import type {
  BaseTransportOptions,
  Transport,
  TransportMakeRequestResponse,
  TransportRequest,
} from "@sentry/core";
import { isPinnedCertificate, type PinnedCollector } from "./certificatePin";
import { filterEnvelopeItems } from "./eventAllowlist";
import type { BoundedQueue } from "./boundedQueue";

/** In-memory partition used only for telemetry, so the pin never affects other traffic. */
const TELEMETRY_PARTITION = "cointmu-telemetry";
const CERT_VERIFY_ACCEPT = 0;
const CERT_VERIFY_REJECT = -2;
const REQUEST_TIMEOUT_MS = 15_000;
const ENVELOPE_CONTENT_TYPE = "application/x-sentry-envelope";
const HEADER_RETRY_AFTER = "retry-after";
const HEADER_RATE_LIMITS = "x-sentry-rate-limits";

let pinnedSession: {
  readonly session: Session;
  readonly collector: PinnedCollector;
} | null = null;

function isSameCollector(a: PinnedCollector, b: PinnedCollector): boolean {
  return a.host === b.host && a.pins.join(",") === b.pins.join(",");
}

/**
 * Returns the telemetry session, whose certificate check accepts only the
 * pinned collector key and rejects every other host and key.
 * @throws When the session already checks against another collector: its
 *   certificate check is set once, so it could not check this one.
 */
function getPinnedSession(collector: PinnedCollector): Session {
  if (pinnedSession) {
    if (!isSameCollector(pinnedSession.collector, collector)) {
      throw new Error(
        `pinned session already serves ${pinnedSession.collector.host}, not ${collector.host}`,
      );
    }
    return pinnedSession.session;
  }
  const telemetrySession = session.fromPartition(TELEMETRY_PARTITION);
  telemetrySession.setCertificateVerifyProc((request, callback) => {
    const isPinned = isPinnedCertificate(
      { hostname: request.hostname, certificatePem: request.certificate.data },
      collector,
    );
    callback(isPinned ? CERT_VERIFY_ACCEPT : CERT_VERIFY_REJECT);
  });
  pinnedSession = { session: telemetrySession, collector };
  return telemetrySession;
}

/**
 * A fetch through the pinned telemetry session, for other requests to the
 * collector host (the announcement feed). A pin failure rejects like any
 * network error.
 * @param collector - The telemetry collector: same host and pins.
 * @returns A fetch that trusts only the pinned key on the collector host.
 */
export function makePinnedFetch(collector: PinnedCollector): typeof fetch {
  return async (input, init) => {
    await app.whenReady();
    const url = input instanceof URL ? input.href : input;
    return getPinnedSession(collector).fetch(url, init);
  };
}

function makePinnedTransport(
  collector: PinnedCollector,
): (options: BaseTransportOptions) => Transport {
  return (options) =>
    createTransport(
      options,
      async (
        request: TransportRequest,
      ): Promise<TransportMakeRequestResponse> => {
        await app.whenReady();
        const response = await getPinnedSession(collector).fetch(options.url, {
          method: "POST",
          headers: { "Content-Type": ENVELOPE_CONTENT_TYPE },
          // Copied into a Buffer: fetch's BodyInit rejects SharedArrayBuffer-backed views.
          body:
            typeof request.body === "string"
              ? request.body
              : Buffer.from(request.body),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        return {
          statusCode: response.status,
          headers: {
            [HEADER_RETRY_AFTER]: response.headers.get(HEADER_RETRY_AFTER),
            [HEADER_RATE_LIMITS]: response.headers.get(HEADER_RATE_LIMITS),
          },
        };
      },
    );
}

export interface TelemetryTransportOptions {
  readonly collector: PinnedCollector;
  readonly queue: BoundedQueue;
  readonly canSend: () => boolean;
}

/**
 * Builds the SDK transport: envelope items are filtered first, then the SDK's
 * offline wrapper retries with backoff, storing failed or held-back envelopes
 * in the bounded queue, and the inner request goes through the pinned session.
 * A TLS pin failure is a network error, so the envelope stays queued.
 * @param options - Collector pin, queue, and the consent gate.
 * @returns A transport factory for `Sentry.init({ transport })`.
 */
export function makeTelemetryTransport(
  options: TelemetryTransportOptions,
): (transportOptions: BaseTransportOptions) => Transport {
  const makeOffline = makeElectronOfflineTransport(
    makePinnedTransport(options.collector),
  );
  return (transportOptions) => {
    const transport = makeOffline({
      ...transportOptions,
      createStore: () => options.queue,
      flushAtStartup: true,
      shouldSend: () => options.canSend(),
    });
    return {
      send: (envelope) => {
        const filtered = filterEnvelopeItems(envelope);
        return filtered ? transport.send(filtered) : Promise.resolve({});
      },
      flush: (timeout) => transport.flush(timeout),
    };
  };
}
