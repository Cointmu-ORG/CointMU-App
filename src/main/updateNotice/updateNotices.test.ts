import { describe, expect, it, vi } from "vitest";
import type { UnsupportedForkInfo } from "../../bridge/types";
import { UpdateNoticeKind } from "../../bridge/update-notice";
import type { ForkCheck } from "../node/forkCheck";
import { createUpdateNotices, type UpdateNoticeDeps } from "./updateNotices";

const FORK: UnsupportedForkInfo = { name: "HEZE", epoch: 10, atMs: 5_000 };
const UPDATE = { minAppVersion: "2.1.0", deadlineMs: 9_000 };
const FORK_NOTICE = { kind: UpdateNoticeKind.FORK, fork: FORK };
const NO_GATEWAY: ForkCheck = { fork: null, isGatewayChecked: false };
const CLEAR: ForkCheck = { fork: null, isGatewayChecked: true };

function setup(
  checks: Array<ForkCheck | Error>,
  overrides: Partial<UpdateNoticeDeps> = {},
) {
  const onChange = vi.fn();
  const notices = createUpdateNotices({
    checkForks: async () => {
      const next = checks.shift();
      if (next === undefined || next instanceof Error) {
        throw next ?? new Error("no check left");
      }
      return next;
    },
    mandatoryUpdate: () => null,
    isFullMode: () => true,
    onChange,
    ...overrides,
  });
  return { notices, onChange };
}

describe("createUpdateNotices", () => {
  it("shows nothing while the pinned clients run every fork", async () => {
    const { notices, onChange } = setup([CLEAR]);

    await notices.poll();

    expect(notices.current()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("pushes an unsupported fork once in full mode", async () => {
    const found = { fork: FORK, isGatewayChecked: true };
    const { notices, onChange } = setup([found, found]);

    await notices.poll();
    await notices.poll();

    expect(notices.current()).toEqual([FORK_NOTICE]);
    expect(onChange).toHaveBeenCalledExactlyOnceWith([FORK_NOTICE]);
  });

  it("shows the fork only in full mode, from the moment of the switch", async () => {
    let isFull = false;
    const { notices, onChange } = setup(
      [{ fork: FORK, isGatewayChecked: true }],
      { isFullMode: () => isFull },
    );
    await notices.poll();
    expect(notices.current()).toEqual([]);

    isFull = true;
    notices.publish();

    expect(onChange).toHaveBeenLastCalledWith([FORK_NOTICE]);
  });

  it("keeps a gateway's fork until a gateway answers without it", async () => {
    const { notices } = setup([
      { fork: FORK, isGatewayChecked: true },
      NO_GATEWAY,
      CLEAR,
    ]);
    await notices.poll();

    await notices.poll();
    expect(notices.current()).toEqual([FORK_NOTICE]);

    await notices.poll();
    expect(notices.current()).toEqual([]);
  });

  it("keeps the last fork when a check fails, and still reads the feed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let update: typeof UPDATE | null = null;
    const { notices } = setup(
      [{ fork: FORK, isGatewayChecked: true }, new Error("bad answer")],
      { mandatoryUpdate: () => update },
    );
    await notices.poll();

    update = UPDATE;
    await expect(notices.poll()).resolves.toBeUndefined();

    expect(notices.current()).toEqual([
      FORK_NOTICE,
      { kind: UpdateNoticeKind.MANDATORY, ...UPDATE },
    ]);
  });

  it("shows a mandatory update in light mode too", async () => {
    const { notices } = setup([CLEAR], {
      isFullMode: () => false,
      mandatoryUpdate: () => UPDATE,
    });

    await notices.poll();

    expect(notices.current()).toEqual([
      { kind: UpdateNoticeKind.MANDATORY, ...UPDATE },
    ]);
  });
});
