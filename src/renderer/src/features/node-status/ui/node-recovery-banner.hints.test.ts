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
});
