import { describe, expect, it, vi } from "vitest";
import {
  ValidatorKeyState,
  ValidatorRunState,
} from "../../bridge/validator-keys";
import { createRunStateWatch, type RunStateReads } from "./runStateWatch";

const MINE = `0x${"ab".repeat(48)}`;
const EPOCH_MS = 1000;

function reads(over: Partial<RunStateReads> = {}) {
  let nowMs = 10_500;
  return {
    advance: (ms: number) => {
      nowMs += ms;
    },
    reads: {
      key: () => ({ pubkey: MINE, state: ValidatorKeyState.ACTIVE_HERE }),
      isFullRunning: () => true,
      isListed: vi.fn(async () => true),
      isSynced: vi.fn(async () => true),
      now: () => nowMs,
      epochOf: (ms: number) => Math.floor(ms / EPOCH_MS),
      epochStartMs: (epoch: number) => epoch * EPOCH_MS,
      ...over,
    } satisfies RunStateReads,
  };
}

describe("createRunStateWatch", () => {
  it("tells each change once, from doppelganger to active", async () => {
    const r = reads();
    const onChange = vi.fn();
    const watch = createRunStateWatch(r.reads, onChange);

    await watch.poll();
    await watch.poll();
    r.advance(2_600);
    await watch.poll();

    expect(onChange.mock.calls).toEqual([
      [ValidatorRunState.DOPPELGANGER],
      [ValidatorRunState.ACTIVE],
    ]);
    expect(watch.current()).toBe(ValidatorRunState.ACTIVE);
  });

  it("starts the doppelganger wait over after Nimbus syncs again", async () => {
    let isSynced = true;
    const r = reads({ isSynced: async () => isSynced });
    const onChange = vi.fn();
    const watch = createRunStateWatch(r.reads, onChange);
    await watch.poll();
    r.advance(5_000);
    await watch.poll();

    isSynced = false;
    await watch.poll();
    isSynced = true;
    await watch.poll();

    expect(onChange.mock.calls.slice(-2)).toEqual([
      [ValidatorRunState.WAITING_FOR_SYNC],
      [ValidatorRunState.DOPPELGANGER],
    ]);
  });

  it("asks Nimbus nothing while full mode does not run", async () => {
    const r = reads({ isFullRunning: () => false });
    const watch = createRunStateWatch(r.reads, vi.fn());

    await watch.poll();

    expect(r.reads.isListed).not.toHaveBeenCalled();
    expect(watch.current()).toBe(ValidatorRunState.NONE);
  });

  it("waits for sync while Nimbus does not answer", async () => {
    const r = reads({
      isListed: vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
    });
    const watch = createRunStateWatch(r.reads, vi.fn());

    await watch.poll();

    expect(watch.current()).toBe(ValidatorRunState.WAITING_FOR_SYNC);
  });

  it("is null without a key", async () => {
    const r = reads({ key: () => null });
    const onChange = vi.fn();
    const watch = createRunStateWatch(r.reads, onChange);

    await watch.poll();

    expect(watch.current()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});
