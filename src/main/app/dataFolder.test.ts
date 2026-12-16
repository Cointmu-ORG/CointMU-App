import { join } from "path";
import { describe, expect, it, vi } from "vitest";

const mode = vi.hoisted(() => ({ current: "light" }));
vi.mock("../network/nodeMode", () => ({
  NodeMode: { LIGHT: "light", FULL: "full" },
  getNodeMode: () => mode.current,
}));
vi.mock("../geth/process/networkConfig", () => ({
  resolveDataDir: () => "/data/cointmu-1912",
  nodeRoot: () => "/data/node",
}));

import { settingsDataFolder } from "./dataFolder";

describe("settingsDataFolder", () => {
  it("shows the node folder in full mode (R16)", () => {
    mode.current = "full";

    expect(settingsDataFolder()).toEqual({
      folder: "/data/node",
      sizedFolder: "/data/node",
    });
  });

  it("keeps the geth datadir and its chain database in light mode", () => {
    mode.current = "light";

    expect(settingsDataFolder()).toEqual({
      folder: "/data/cointmu-1912",
      sizedFolder: join("/data/cointmu-1912", "geth", "chaindata"),
    });
  });
});
