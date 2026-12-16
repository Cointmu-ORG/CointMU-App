import { describe, expect, it } from "vitest";

const NODE_LOCALES = import.meta.glob<{
  gateway: { fullNodeMode: string; banner: Record<string, string> };
}>("../../../locales/*/node.json", { eager: true, import: "default" });
const IPV4 = /\b\d{1,3}(\.\d{1,3}){3}\b/;

describe("gateway banner text (R20)", () => {
  it("no locale names ZeroTier or an address in the banner", () => {
    const leaks = Object.entries(NODE_LOCALES).flatMap(([path, node]) =>
      Object.values(node.gateway.banner)
        .filter(
          (text) =>
            /zerotier/i.test(text) || IPV4.test(text) || text.includes("://"),
        )
        .map((text) => `${path}: ${text}`),
    );

    expect(Object.keys(NODE_LOCALES)).toHaveLength(7);
    expect(leaks).toEqual([]);
  });

  it("every locale has the button and both unreachable texts", () => {
    const missing = Object.entries(NODE_LOCALES)
      .filter(
        ([, { gateway }]) =>
          !gateway.fullNodeMode ||
          !gateway.banner.unreachable ||
          !gateway.banner.unreachableFullMode,
      )
      .map(([path]) => path);

    expect(missing).toEqual([]);
  });
});
