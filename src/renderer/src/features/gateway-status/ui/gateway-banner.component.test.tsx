// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GatewayState, type GatewayStatus } from "@bridge/types";
import { useGatewayStatus } from "@/shared/model";
import { GatewayBanner } from "./gateway-banner.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { time?: string }) =>
      options?.time === undefined ? key : `${key}(${options.time})`,
    i18n: { language: "en" },
  }),
}));

const retry = vi.hoisted(() => vi.fn());
vi.mock("../api/gateway.service", () => ({ retryGateways: retry }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const status = (
  state: GatewayState,
  lastOkAtMs: number | null = null,
): GatewayStatus => ({
  state,
  endpointId: null,
  lastOkAtMs,
  mismatch: null,
  head: null,
});

// A client root: zustand gives server rendering only its initial state.
const render = (value: GatewayStatus | null): string => {
  useGatewayStatus.getState().setStatus(value);
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(<GatewayBanner />));
  const html = container.innerHTML;
  act(() => root.unmount());
  return html;
};

describe("GatewayBanner", () => {
  afterEach(() => useGatewayStatus.getState().setStatus(null));

  it.each([
    null,
    status(GatewayState.CONNECTED),
    status(GatewayState.CONNECTING),
  ])("shows nothing for %j", (value) => {
    expect(render(value)).toBe("");
  });

  it("explains that the servers are campus or ZeroTier only, with Retry", () => {
    const html = render(status(GatewayState.UNREACHABLE));

    expect(html).toContain('role="alert"');
    expect(html).toContain("node:gateway.banner.unreachable");
    expect(html).toContain("node:gateway.retry");
  });

  it("has no full node mode button until phase 10", () => {
    expect(render(status(GatewayState.UNREACHABLE))).not.toContain("fullNode");
  });

  it("says since when balances are out of date after a lost connection", () => {
    const html = render(
      status(GatewayState.LOST, Date.UTC(2026, 11, 7, 9, 30)),
    );

    expect(html).toMatch(/node:gateway\.banner\.lost\(.*2026.*\)/);
    expect(html).toContain("node:gateway.retry");
  });

  it("says that nothing was sent when the servers are on another network", () => {
    const html = render(status(GatewayState.WRONG_CHAIN, 1));

    expect(html).toContain("node:gateway.banner.wrong-chain");
    expect(html).not.toContain("node:gateway.retry");
  });

  it("shows the status main answers after Retry", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    useGatewayStatus.getState().setStatus(status(GatewayState.UNREACHABLE));
    retry.mockResolvedValue(status(GatewayState.CONNECTED, 2));
    await act(async () => root.render(<GatewayBanner />));

    await act(async () => container.querySelector("button")?.click());

    expect(retry).toHaveBeenCalledTimes(1);
    expect(container.innerHTML).toBe("");
    act(() => root.unmount());
  });
});
