import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const mode = vi.hoisted(() => ({ current: "light" }));

vi.mock("../network/nodeMode", () => ({
  NodeMode: { LIGHT: "light", FULL: "full" },
  getNodeMode: () => mode.current,
}));
vi.mock("../geth/process/gethProcess", () => ({
  killGethProcess: vi.fn(async () => {
    calls.push("geth stopped");
  }),
}));

import { trackNimbus } from "./fullStop";
import { stopNode } from "./nodeStop";

beforeEach(() => {
  calls.length = 0;
  mode.current = "light";
});

describe("stopNode", () => {
  it("stops Nimbus before geth in full mode", async () => {
    mode.current = "full";
    trackNimbus({
      pid: 3,
      exited: new Promise(() => undefined),
      stop: async () => {
        calls.push("nimbus stopped");
      },
    });

    await stopNode();

    expect(calls).toEqual(["nimbus stopped", "geth stopped"]);
  });

  it("in light mode still stops a Nimbus a switch to light is stopping, before geth", async () => {
    trackNimbus({
      pid: 4,
      exited: new Promise(() => undefined),
      stop: async () => {
        calls.push("nimbus stopped");
      },
    });

    await stopNode();

    expect(calls).toEqual(["nimbus stopped", "geth stopped"]);
  });

  it("stops geth only in light mode", async () => {
    await stopNode();

    expect(calls).toEqual(["geth stopped"]);
  });
});
