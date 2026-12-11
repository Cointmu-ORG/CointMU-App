// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CrossCheckKind,
  GatewayState,
  type CrossCheckMismatch,
  type GatewayStatus,
} from "@bridge/types";
import { useGatewayStatus } from "@/shared/model";
import { GatewayBanner } from "./gateway-banner.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options === undefined ? key : `${key}${JSON.stringify(options)}`,
    i18n: { language: "en" },
  }),
}));

const dismiss = vi.hoisted(() => vi.fn());
vi.mock("../api/gateway.service", () => ({
  retryGateways: vi.fn(),
  dismissMismatch: dismiss,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const MISMATCH: CrossCheckMismatch = {
  kind: CrossCheckKind.NONCE,
  selectedId: "gw-1",
  otherId: "gw-2",
  selectedValue: "3",
  otherValue: "4",
  atMs: 1,
};

const status = (state: GatewayState): GatewayStatus => ({
  state,
  endpointId: "gw-2",
  lastOkAtMs: 1,
  mismatch: MISMATCH,
  head: null,
});

function mount(value: GatewayStatus) {
  useGatewayStatus.getState().setStatus(value);
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(<GatewayBanner />));
  return { container, unmount: () => act(() => root.unmount()) };
}

describe("mismatch banner", () => {
  afterEach(() => useGatewayStatus.getState().setStatus(null));

  it("names both servers and both values while connected", () => {
    const { container, unmount } = mount(status(GatewayState.CONNECTED));
    const html = container.innerHTML;

    expect(html).toContain('role="alert"');
    expect(html).toContain("node:gateway.banner.mismatch");
    expect(html).toContain("gw-1");
    expect(html).toContain("gw-2");
    expect(html).toContain('"selectedValue":"3"');
    expect(html).toContain('"otherValue":"4"');
    expect(html).toContain("node:gateway.mismatchKind.nonce");
    unmount();
  });

  it("gives way to the lost banner", () => {
    const { container, unmount } = mount(status(GatewayState.LOST));

    expect(container.innerHTML).toContain("node:gateway.banner.lost");
    expect(container.innerHTML).not.toContain("node:gateway.banner.mismatch");
    unmount();
  });

  const clickDismiss = (container: HTMLElement) =>
    act(async () =>
      [...container.querySelectorAll("button")]
        .find((b) => b.textContent?.includes("node:gateway.dismiss"))
        ?.click(),
    );

  /** Main answers Dismiss by pushing this status, as broadcastGatewayStatus does. */
  const mainPushes = (next: GatewayStatus) =>
    dismiss.mockImplementation(async () => {
      useGatewayStatus.getState().setStatus(next);
    });

  it("clears the mismatch once main pushes the dismissed status", async () => {
    mainPushes({ ...status(GatewayState.CONNECTED), mismatch: null });
    const { container, unmount } = mount(status(GatewayState.CONNECTED));

    await clickDismiss(container);

    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(useGatewayStatus.getState().status?.mismatch).toBeNull();
    expect(container.innerHTML).toBe("");
    unmount();
  });

  it("keeps a newer mismatch main pushed while Dismiss was in flight", async () => {
    const newer = { ...MISMATCH, selectedId: "gw-3", atMs: 2 };
    mainPushes({ ...status(GatewayState.CONNECTED), mismatch: newer });
    const { container, unmount } = mount(status(GatewayState.CONNECTED));

    await clickDismiss(container);

    expect(useGatewayStatus.getState().status?.mismatch).toEqual(newer);
    expect(container.innerHTML).toContain("gw-3");
    unmount();
  });
});
