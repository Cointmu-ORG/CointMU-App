import { describe, expect, it, vi } from "vitest";
import { DEFAULT_POS_SCHEDULE } from "../../bridge/pos-schedule";
import { POS_SWITCH_KEY, createPosScheduleService } from "./posScheduleService";

const ISSUED_AT_MS = Date.parse("2026-12-10T12:00:00+07:00");
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const SWITCH_AT = "2027-02-01T00:00:00+07:00";
const LATER_SWITCH_AT = "2027-03-01T00:00:00+07:00";

function memoryStore() {
  const values = new Map<string, unknown>();
  return {
    get: (key: string) => values.get(key),
    set: (key: string, value: unknown) => values.set(key, value),
  };
}

function setup(store = memoryStore(), nowMs = ISSUED_AT_MS) {
  const onInvalid = vi.fn();
  const onChange = vi.fn();
  const onDiscard = vi.fn();
  const service = createPosScheduleService({
    store,
    onInvalid,
    onChange,
    onDiscard,
    now: () => nowMs,
  });
  return { service, store, onInvalid, onChange, onDiscard };
}

describe("createPosScheduleService", () => {
  it("uses the build's schedule before any feed", () => {
    expect(setup().service.get()).toEqual(DEFAULT_POS_SCHEDULE);
  });

  it("uses the switch time of a verified override", () => {
    const { service, onChange } = setup();

    service.applyFeed({
      issuedAtMs: ISSUED_AT_MS,
      posSwitch: { switchAt: SWITCH_AT },
    });

    expect(service.get().switchAtMs).toBe(Date.parse(SWITCH_AT));
    expect(onChange).toHaveBeenCalledWith(service.get());
  });

  it("reads switchAt null as a postponed switch", () => {
    const { service } = setup();

    service.applyFeed({
      issuedAtMs: ISSUED_AT_MS,
      posSwitch: { switchAt: null },
    });

    expect(service.get().switchAtMs).toBeNull();
  });

  it("keeps the build's schedule for a feed without posSwitch", () => {
    const { service, onChange } = setup();

    service.applyFeed({ issuedAtMs: ISSUED_AT_MS, posSwitch: undefined });

    expect(service.get()).toEqual(DEFAULT_POS_SCHEDULE);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("ignores and reports an invalid override, keeping the last good one", () => {
    const { service, onInvalid } = setup();
    service.applyFeed({
      issuedAtMs: ISSUED_AT_MS,
      posSwitch: { switchAt: SWITCH_AT },
    });

    service.applyFeed({
      issuedAtMs: ISSUED_AT_MS + HOUR_MS,
      posSwitch: { switchAt: "soon" },
    });

    expect(onInvalid).toHaveBeenCalledWith(expect.stringContaining("switchAt"));
    expect(service.get().switchAtMs).toBe(Date.parse(SWITCH_AT));
  });

  it("never lets an older feed overwrite a newer override", () => {
    const { service } = setup();
    service.applyFeed({
      issuedAtMs: ISSUED_AT_MS,
      posSwitch: { switchAt: LATER_SWITCH_AT },
    });

    service.applyFeed({
      issuedAtMs: ISSUED_AT_MS - HOUR_MS,
      posSwitch: { switchAt: SWITCH_AT },
    });
    service.applyFeed({ issuedAtMs: ISSUED_AT_MS, posSwitch: undefined });

    expect(service.get().switchAtMs).toBe(Date.parse(LATER_SWITCH_AT));
  });

  it("withdraws the override when a newer feed drops posSwitch", () => {
    const { service, onChange } = setup();
    service.applyFeed({
      issuedAtMs: ISSUED_AT_MS,
      posSwitch: { switchAt: null },
    });

    service.applyFeed({
      issuedAtMs: ISSUED_AT_MS + HOUR_MS,
      posSwitch: undefined,
    });

    expect(service.get()).toEqual(DEFAULT_POS_SCHEDULE);
    expect(onChange).toHaveBeenLastCalledWith(DEFAULT_POS_SCHEDULE);
  });

  it("keeps a withdrawal safe from an older feed that still had posSwitch", () => {
    const { service } = setup();
    service.applyFeed({ issuedAtMs: ISSUED_AT_MS, posSwitch: undefined });

    service.applyFeed({
      issuedAtMs: ISSUED_AT_MS - HOUR_MS,
      posSwitch: { switchAt: null },
    });

    expect(service.get()).toEqual(DEFAULT_POS_SCHEDULE);
  });

  it("reads the stored override after a restart", () => {
    const store = memoryStore();
    setup(store).service.applyFeed({
      issuedAtMs: ISSUED_AT_MS,
      posSwitch: { switchAt: SWITCH_AT },
    });

    const restarted = setup(store).service;

    expect(restarted.get().switchAtMs).toBe(Date.parse(SWITCH_AT));
    expect(store.get(POS_SWITCH_KEY)).toMatchObject({
      issuedAtMs: ISSUED_AT_MS,
    });
  });

  describe("at startup, a stored override from a feed issued ahead of this clock", () => {
    const storedAt = (issuedAtMs: number) => {
      const store = memoryStore();
      store.set(POS_SWITCH_KEY, {
        issuedAtMs,
        schedule: { noticeStartMs: 1, switchAtMs: null },
      });
      return store;
    };

    it("is discarded beyond the 10 minute clock skew, so newer feeds apply", () => {
      const store = storedAt(ISSUED_AT_MS + DAY_MS);

      const { service, onDiscard } = setup(store);
      service.applyFeed({ issuedAtMs: ISSUED_AT_MS, posSwitch: undefined });

      expect(onDiscard).toHaveBeenCalledWith(expect.stringContaining("ahead"));
      expect(service.get()).toEqual(DEFAULT_POS_SCHEDULE);
      expect(store.get(POS_SWITCH_KEY)).toMatchObject({
        issuedAtMs: ISSUED_AT_MS,
      });
    });

    it("is kept within the clock skew", () => {
      const store = storedAt(ISSUED_AT_MS + 5 * MINUTE_MS);

      const { service, onDiscard } = setup(store);

      expect(onDiscard).not.toHaveBeenCalled();
      expect(service.get().switchAtMs).toBeNull();
    });
  });

  it("falls back to the build's schedule when the stored value is corrupt", () => {
    const store = memoryStore();
    store.set(POS_SWITCH_KEY, { issuedAtMs: "x", schedule: null });

    expect(setup(store).service.get()).toEqual(DEFAULT_POS_SCHEDULE);
  });
});
