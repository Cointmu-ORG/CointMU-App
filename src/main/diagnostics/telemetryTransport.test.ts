import { beforeEach, describe, expect, it, vi } from "vitest";
import { CERT_A_PEM, CERT_A_PIN, CERT_B_PEM } from "./certificatePin.fixtures";

type VerifyProc = (
  request: { hostname: string; certificate: { data: string } },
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
vi.mock("@sentry/electron/main", () => ({
  createTransport: vi.fn(),
  makeElectronOfflineTransport: vi.fn(),
}));

const CERT_VERIFY_ACCEPT = 0;
const CERT_VERIFY_REJECT = -2;
const COLLECTOR = { host: "10.64.24.104", pins: [CERT_A_PIN] };
const FEED_URL = "https://10.64.24.104/v1/announcements";

function verify(hostname: string, pem: string): number {
  let result = Number.NaN;
  fake.verifyProc?.({ hostname, certificate: { data: pem } }, (code) => {
    result = code;
  });
  return result;
}

// A fresh module per test: the pinned session is cached at module level.
async function loadMakePinnedFetch() {
  vi.resetModules();
  return (await import("./telemetryTransport")).makePinnedFetch;
}

describe("makePinnedFetch", () => {
  beforeEach(() => {
    fake.verifyProc = null;
    fake.fetch.mockReset().mockResolvedValue(new Response("feed"));
    fake.fromPartition.mockReset().mockReturnValue({
      setCertificateVerifyProc: (proc: VerifyProc) => {
        fake.verifyProc = proc;
      },
      fetch: fake.fetch,
    });
  });

  it("fetches through the pinned telemetry session", async () => {
    const makePinnedFetch = await loadMakePinnedFetch();
    const init = { headers: { "User-Agent": "CointMU-Desktop" } };

    const response = await makePinnedFetch(COLLECTOR)(FEED_URL, init);

    expect(await response.text()).toBe("feed");
    expect(fake.fromPartition).toHaveBeenCalledWith("cointmu-telemetry");
    expect(fake.fetch).toHaveBeenCalledWith(FEED_URL, init);
  });

  it("accepts only the pinned key on the collector host", async () => {
    const makePinnedFetch = await loadMakePinnedFetch();

    await makePinnedFetch(COLLECTOR)(FEED_URL);

    expect(verify(COLLECTOR.host, CERT_A_PEM)).toBe(CERT_VERIFY_ACCEPT);
    expect(verify(COLLECTOR.host, CERT_B_PEM)).toBe(CERT_VERIFY_REJECT);
    expect(verify("10.64.24.105", CERT_A_PEM)).toBe(CERT_VERIFY_REJECT);
  });

  it("refuses a second collector instead of checking it against the first", async () => {
    const makePinnedFetch = await loadMakePinnedFetch();
    await makePinnedFetch(COLLECTOR)(FEED_URL);
    const other = { host: "10.64.24.105", pins: [CERT_A_PIN] };

    await expect(
      makePinnedFetch(other)("https://10.64.24.105/v1/announcements"),
    ).rejects.toThrow("pinned session already serves 10.64.24.104");
    expect(fake.fetch).toHaveBeenCalledTimes(1);
  });

  it("refuses the same host with other pins", async () => {
    const makePinnedFetch = await loadMakePinnedFetch();
    await makePinnedFetch(COLLECTOR)(FEED_URL);
    const rotated = { ...COLLECTOR, pins: [CERT_A_PIN, "other"] };

    await expect(makePinnedFetch(rotated)(FEED_URL)).rejects.toThrow(
      "pinned session already serves 10.64.24.104",
    );
  });

  it("reuses the session for the same collector", async () => {
    const makePinnedFetch = await loadMakePinnedFetch();

    await makePinnedFetch(COLLECTOR)(FEED_URL);
    await makePinnedFetch({ ...COLLECTOR, pins: [...COLLECTOR.pins] })(
      FEED_URL,
    );

    expect(fake.fromPartition).toHaveBeenCalledTimes(1);
    expect(fake.fetch).toHaveBeenCalledTimes(2);
  });
});
