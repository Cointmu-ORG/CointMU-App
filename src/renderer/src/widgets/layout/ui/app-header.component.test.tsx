import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppHeader } from "./app-header.component";

vi.mock("./custom-title-bar.component", () => ({
  CustomTitleBar: () => <p>title bar</p>,
}));
vi.mock("@/features/mining", () => ({
  NodeRecoveryBanner: () => <p>node recovery</p>,
}));
vi.mock("@/features/chain-maintenance", () => ({
  SyncStallBanner: () => <p>sync stall</p>,
}));

describe("read-only app header", () => {
  it("has no banners about a local node", () => {
    expect(renderToStaticMarkup(<AppHeader />)).toBe("<p>title bar</p>");
  });
});
