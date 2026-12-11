import { describe, expect, it } from "vitest";
import { TelemetryConfigProblem } from "../diagnostics/telemetryConfig";
import { feedCollector } from "./feedCollector";

const PIN = "RSQDQXCHCJcgQL+738dQJLMflrg0OMKZpGSmFpFkH+A=";
const COLLECTOR = { host: "203.0.113.10", pins: [PIN] };
const TELEMETRY = {
  ok: true,
  config: { dsn: "https://key@203.0.113.10:443/1", collector: COLLECTOR },
} as const;

describe("feedCollector", () => {
  it("uses the telemetry collector for a feed on its host", () => {
    expect(
      feedCollector("https://203.0.113.10/v1/announcements", TELEMETRY),
    ).toBe(COLLECTOR);
  });

  it("ignores the port, as the certificate check sees the hostname only", () => {
    expect(
      feedCollector("https://203.0.113.10:443/v1/announcements", TELEMETRY),
    ).toBe(COLLECTOR);
  });

  it("refuses a feed on another host: the pin is the telemetry host's", () => {
    expect(
      feedCollector("https://203.0.113.11/v1/announcements", TELEMETRY),
    ).toBeNull();
  });

  it("refuses when the build has no telemetry pin to trust", () => {
    const missing = {
      ok: false,
      problem: TelemetryConfigProblem.MISSING,
    } as const;

    expect(
      feedCollector("https://203.0.113.10/v1/announcements", missing),
    ).toBeNull();
  });

  it("refuses a feed URL that does not parse", () => {
    expect(feedCollector("not a url", TELEMETRY)).toBeNull();
  });
});
