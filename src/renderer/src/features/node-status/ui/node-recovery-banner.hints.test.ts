import { describe, expect, it } from "vitest";
import { NodeBlockReason } from "@bridge/types";

// The banner builds node:recovery.hint.<reason>, which the i18n audit cannot see.
const NODE_LOCALES = import.meta.glob<{
  recovery: { hint: Record<string, string> };
}>("../../../locales/*/node.json", { eager: true, import: "default" });

describe("node recovery hints", () => {
  it.each(Object.values(NodeBlockReason))(
    "explain %s in every locale",
    (reason) => {
      const missing = Object.entries(NODE_LOCALES)
        .filter(([, node]) => !node.recovery.hint[reason])
        .map(([path]) => path);

      expect(Object.keys(NODE_LOCALES)).toHaveLength(7);
      expect(missing).toEqual([]);
    },
  );

  const CHECKPOINT_REASONS = [
    NodeBlockReason.OFF_CAMPUS_NO_GATEWAY,
    NodeBlockReason.CHECKPOINT_MISMATCH,
  ];
  const IPV4 = /\b\d{1,3}(\.\d{1,3}){3}\b/;

  it.each(CHECKPOINT_REASONS)(
    "the %s text names no ZeroTier and no address in any locale",
    (reason) => {
      const leaks = Object.entries(NODE_LOCALES)
        .map(([path, node]) => [path, node.recovery.hint[reason] ?? ""])
        .filter(
          ([, text]) =>
            /zerotier/i.test(text) || IPV4.test(text) || text.includes("://"),
        );

      expect(leaks).toEqual([]);
    },
  );

  it("the off-campus text in id uses Anda", () => {
    const id = Object.entries(NODE_LOCALES).find(([path]) =>
      path.includes("/id/"),
    )?.[1];
    const text = id?.recovery.hint[NodeBlockReason.OFF_CAMPUS_NO_GATEWAY];

    expect(text).toContain("Anda");
    expect(text).not.toMatch(/\bkamu\b/i);
  });
});
