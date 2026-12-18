import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ServerReachability } from "@bridge/types";
import { useServerReachability } from "../lib/server-reachability.hook";
import { ServerStatus } from "./server-status.component";
import { ServersUnreachable } from "./servers-unreachable.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../lib/server-reachability.hook", () => ({
  useServerReachability: vi.fn(),
}));

function renderGate(state: ServerReachability): string {
  vi.mocked(useServerReachability).mockReturnValue(state);
  return renderToStaticMarkup(
    <ServersUnreachable>
      <p>wallet page</p>
    </ServersUnreachable>,
  );
}

describe("ServersUnreachable", () => {
  it("replaces the page with the campus network or VPN hint when no server answers", () => {
    const html = renderGate("unreachable");

    expect(html).toContain("common:servers.unreachableTitle");
    expect(html).toContain("common:servers.unreachableBody");
    expect(html).not.toContain("wallet page");
  });

  it.each(["reachable", "unknown"] as const)(
    "shows the page while the servers are %s",
    (state) => {
      const html = renderGate(state);

      expect(html).toContain("wallet page");
      expect(html).not.toContain("common:servers.unreachableTitle");
    },
  );
});

describe("ServerStatus", () => {
  it.each([
    ["reachable", "common:servers.statusReachable"],
    ["unreachable", "common:servers.statusUnreachable"],
    ["unknown", "common:servers.statusChecking"],
  ] as const)("names the %s state", (state, key) => {
    vi.mocked(useServerReachability).mockReturnValue(state);

    expect(renderToStaticMarkup(<ServerStatus />)).toContain(key);
  });
});
