import { describe, expect, it } from "vitest";
import { NodeBlockReason, SwitchRefusal } from "@bridge/types";
import { refusalMessageOf } from "./full-mode-refusal";

describe("refusalMessageOf", () => {
  it("uses the recovery hint of a start refusal", () => {
    expect(
      refusalMessageOf({ reason: NodeBlockReason.OFF_CAMPUS_NO_GATEWAY }, "en"),
    ).toEqual({
      key: "node:recovery.hint.OFF_CAMPUS_NO_GATEWAY",
      values: {},
    });
  });

  it("names the fork, its epoch and a date for FORK_UNSUPPORTED", () => {
    const message = refusalMessageOf(
      {
        reason: NodeBlockReason.FORK_UNSUPPORTED,
        fork: { name: "HEZE", epoch: 4096, atMs: 1_800_000_000_000 },
      },
      "en",
    );

    expect(message?.key).toBe("node:recovery.hint.FORK_UNSUPPORTED");
    expect(message?.values).toMatchObject({ fork: "HEZE", epoch: 4096 });
    expect(message?.values.date).toEqual(expect.any(String));
  });

  it("has no date for a fork with an unreadable epoch", () => {
    expect(
      refusalMessageOf(
        {
          reason: NodeBlockReason.FORK_UNSUPPORTED,
          fork: { name: "HEZE", epoch: null, atMs: null },
        },
        "en",
      ),
    ).toEqual({
      key: "node:recovery.hint.FORK_UNSUPPORTED_UNKNOWN",
      values: { fork: "HEZE" },
    });
  });

  it("explains LOW_RESOURCES and says nothing after a declined download", () => {
    expect(
      refusalMessageOf({ reason: SwitchRefusal.LOW_RESOURCES }, "en")?.key,
    ).toBe("settings:networkSettings.nodeMode.LOW_RESOURCES");
    expect(
      refusalMessageOf({ reason: SwitchRefusal.DOWNLOAD_DECLINED }, "en"),
    ).toBeNull();
  });
});
