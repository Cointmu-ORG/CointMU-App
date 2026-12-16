// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GatewayState,
  NodeBlockReason,
  type GatewayStatus,
  type SwitchResult,
} from "@bridge/types";
import { useGatewayStatus, useNodeMode } from "@/shared/model";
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
const setMode = vi.hoisted(() => vi.fn());
vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  setNodeMode: setMode,
}));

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
  afterEach(() => {
    useGatewayStatus.getState().setStatus(null);
    useNodeMode.setState({ mode: null });
  });

  it.each([
    null,
    status(GatewayState.CONNECTED),
    status(GatewayState.CONNECTING),
  ])("shows nothing for %j", (value) => {
    expect(render(value)).toBe("");
  });

  it("explains that the servers are campus only, with Retry", () => {
    const html = render(status(GatewayState.UNREACHABLE));

    expect(html).toContain('role="alert"');
    expect(html).toContain("node:gateway.banner.unreachable");
    expect(html).toContain("node:gateway.retry");
  });

  it("shows Full node mode when no gateway ever answered", () => {
    expect(render(status(GatewayState.UNREACHABLE))).toContain(
      "node:gateway.fullNodeMode",
    );
  });

  it("hides it when gateways answered earlier in this run", () => {
    expect(render(status(GatewayState.LOST, 1))).not.toContain(
      "node:gateway.fullNodeMode",
    );
  });

  it("hides it in full mode, where the text offers no switch", () => {
    useNodeMode.setState({ mode: "full" });

    const html = render(status(GatewayState.UNREACHABLE));

    expect(html).not.toContain("node:gateway.fullNodeMode");
    expect(html).toContain("node:gateway.banner.unreachableFullMode");
  });

  it("shows the off-campus message when the switch is refused", async () => {
    setMode.mockResolvedValue({
      ok: false,
      reason: NodeBlockReason.OFF_CAMPUS_NO_GATEWAY,
    } satisfies SwitchResult);
    const container = document.createElement("div");
    const root = createRoot(container);
    useGatewayStatus.getState().setStatus(status(GatewayState.UNREACHABLE));
    await act(async () => root.render(<GatewayBanner />));
    const button = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "node:gateway.fullNodeMode",
    );

    await act(async () => button?.click());

    expect(setMode).toHaveBeenCalledWith({ mode: "full" });
    expect(container.textContent).toContain(
      "node:recovery.hint.OFF_CAMPUS_NO_GATEWAY",
    );
    act(() => root.unmount());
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
