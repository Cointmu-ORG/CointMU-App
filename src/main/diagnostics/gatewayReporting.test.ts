import { beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
}));
vi.mock("@sentry/electron/main", () => sentry);

// A fresh module per test: reported endpoints are remembered per run.
async function loadReporter() {
  vi.resetModules();
  return (await import("./gatewayReporting")).reportGatewayChainFailure;
}

describe("reportGatewayChainFailure", () => {
  beforeEach(() => {
    sentry.addBreadcrumb.mockClear();
    sentry.captureMessage.mockClear();
  });

  it("reports each endpoint once per run, with a breadcrumb every time", async () => {
    const report = await loadReporter();

    report("gw-1");
    report("gw-1");

    expect(sentry.addBreadcrumb).toHaveBeenCalledTimes(2);
    expect(sentry.addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({ category: "gateway", level: "warning" }),
    );
    expect(sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(sentry.captureMessage).toHaveBeenCalledWith(
      "gateway chain check failed: gw-1",
      { level: "warning" },
    );
  });

  it("reports another endpoint separately", async () => {
    const report = await loadReporter();

    report("gw-1");
    report("gw-2");

    expect(sentry.captureMessage).toHaveBeenCalledTimes(2);
  });
});
