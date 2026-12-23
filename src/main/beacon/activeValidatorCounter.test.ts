import { describe, expect, it, vi } from "vitest";
import { BeaconError } from "./beaconErrors";
import { createActiveValidatorCounter } from "./activeValidatorCounter";

const SLOT_MS = 6000;
const SLOTS_PER_EPOCH = 32;
const EPOCH_MS = SLOT_MS * SLOTS_PER_EPOCH;
const ACTIVE = 64;

function setup(read: () => Promise<number>) {
  let nowMs = 1_000_000;
  const client = {
    chainSpec: vi.fn(async () => ({
      slotDurationMs: SLOT_MS,
      slotsPerEpoch: SLOTS_PER_EPOCH,
      ejectionBalanceGwei: "16000000000",
      shardCommitteePeriod: 256,
      minWithdrawabilityDelay: 256,
    })),
    activeValidatorCount: vi.fn(read),
  };
  const warn = vi.fn();
  const count = createActiveValidatorCounter({
    client,
    now: () => nowMs,
    warn,
  });
  const advance = (ms: number): void => {
    nowMs += ms;
  };
  return { client, warn, count, advance };
}

describe("createActiveValidatorCounter", () => {
  it("reads the list once per epoch", async () => {
    const { client, count, advance } = setup(async () => ACTIVE);

    expect(await count()).toBe(ACTIVE);
    advance(EPOCH_MS - 1);
    expect(await count()).toBe(ACTIVE);
    expect(client.activeValidatorCount).toHaveBeenCalledTimes(1);

    advance(1);
    await count();
    expect(client.activeValidatorCount).toHaveBeenCalledTimes(2);
    expect(client.chainSpec).toHaveBeenCalledTimes(1);
  });

  it("shares one read between callers that ask at once", async () => {
    const { client, count } = setup(async () => ACTIVE);

    const both = await Promise.all([count(), count()]);

    expect(both).toEqual([ACTIVE, ACTIVE]);
    expect(client.activeValidatorCount).toHaveBeenCalledTimes(1);
  });

  it.each([400, 403, 404, 405])(
    "gives null for an epoch when a gateway refuses the path (HTTP %i)",
    async (status) => {
      const { client, count, advance, warn } = setup(async () => {
        throw new BeaconError("refused", status);
      });

      expect(await count()).toBeNull();
      expect(await count()).toBeNull();
      expect(client.activeValidatorCount).toHaveBeenCalledTimes(1);
      advance(EPOCH_MS);
      expect(await count()).toBeNull();
      expect(client.activeValidatorCount).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects other failures without caching them", async () => {
    const read = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new BeaconError("beacon unreachable"))
      .mockResolvedValueOnce(ACTIVE);
    const { count, warn } = setup(read);

    await expect(count()).rejects.toThrow("unreachable");
    expect(await count()).toBe(ACTIVE);
    expect(warn).not.toHaveBeenCalled();
  });

  it("rejects a 5xx instead of hiding it as refused", async () => {
    const { count } = setup(async () => {
      throw new BeaconError("server error", 503);
    });

    await expect(count()).rejects.toThrow("server error");
  });
});
