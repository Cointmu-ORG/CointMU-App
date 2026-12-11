// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayState, type GatewayStatus } from "@bridge/types";
import { useGatewayStatus } from "@/shared/model";
import { GatewayNodeStatus } from "./gateway-node-status.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options === undefined ? key : `${key}${JSON.stringify(options)}`,
    i18n: { language: "en" },
  }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const CONNECTED: GatewayStatus = {
  state: GatewayState.CONNECTED,
  endpointId: "gw-2",
  lastOkAtMs: 1,
  mismatch: null,
  head: { block: 12_345, lagBlocks: 3 },
};

let container: HTMLDivElement;
let root: Root;

function render(status: GatewayStatus | null): string {
  useGatewayStatus.getState().setStatus(status);
  act(() => root.render(<GatewayNodeStatus />));
  return container.textContent ?? "";
}

beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  useGatewayStatus.getState().setStatus(null);
});

describe("GatewayNodeStatus", () => {
  it("names the selected gateway with its head block and lag", () => {
    const text = render(CONNECTED);

    expect(text).toContain("gw-2");
    expect(text).toContain("node:gateway.card.headBlock");
    expect(text).toContain("12,345");
    expect(text).toContain("node:gateway.card.lagBlocks");
    expect(text).toContain("3");
    expect(text).not.toContain("node:gateway.card.noneTitle");
  });

  it.each([GatewayState.UNREACHABLE, GatewayState.LOST])(
    "says no gateway answers when %s",
    (state) => {
      const text = render({
        ...CONNECTED,
        state,
        endpointId: null,
        head: null,
      });

      expect(text).toContain("node:gateway.card.noneTitle");
      expect(text).not.toContain("node:gateway.card.headBlock");
    },
  );

  it("says it is connecting before the first answer", () => {
    expect(render(null)).toContain("node:gateway.card.connecting");
  });
});
