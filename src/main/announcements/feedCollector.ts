import type { PinnedCollector } from "../diagnostics/certificatePin";
import type { TelemetryConfigResult } from "../diagnostics/telemetryConfig";

/**
 * The feed is served by the telemetry proxy, behind its self-signed
 * certificate, so it is fetched through the pinned telemetry session and
 * trusts exactly the telemetry pin. No other host or key is trusted.
 * @param feedUrl - MAIN_VITE_ANNOUNCE_FEED_URL, already checked to be https.
 * @param telemetry - The build's telemetry config (DSN host and pins).
 * @returns The telemetry collector when the feed is on its host; null when
 *   the build has no usable pin or the feed is elsewhere (announcements off).
 */
export function feedCollector(
  feedUrl: string,
  telemetry: TelemetryConfigResult,
): PinnedCollector | null {
  if (!telemetry.ok) return null;
  const { collector } = telemetry.config;
  return URL.parse(feedUrl)?.hostname === collector.host ? collector : null;
}
