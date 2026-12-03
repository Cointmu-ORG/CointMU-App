import { describe, expect, it } from "vitest";
import { NOTICE_START_MS } from "../../bridge/pos-schedule";
import { PosSwitchKind, isStoredPosSwitch, parsePosSwitch } from "./posSwitch";

const ISSUED_AT_MS = Date.parse("2026-12-10T12:00:00+07:00");
const DAY_MS = 86_400_000;

describe("parsePosSwitch", () => {
  it("is absent when the feed has no posSwitch", () => {
    expect(parsePosSwitch(undefined, ISSUED_AT_MS)).toEqual({
      kind: PosSwitchKind.ABSENT,
    });
  });

  it("reads an ISO switchAt and an earlier noticeStartAt", () => {
    const result = parsePosSwitch(
      {
        switchAt: "2027-02-01T00:00:00+07:00",
        noticeStartAt: "2026-12-12T00:00:00+07:00",
      },
      ISSUED_AT_MS,
    );

    expect(result).toEqual({
      kind: PosSwitchKind.OVERRIDE,
      schedule: {
        noticeStartMs: Date.parse("2026-12-12T00:00:00+07:00"),
        switchAtMs: Date.parse("2027-02-01T00:00:00+07:00"),
      },
    });
  });

  it("keeps the default notice start when it is before the switch", () => {
    const result = parsePosSwitch(
      { switchAt: "2027-02-01T00:00:00Z" },
      ISSUED_AT_MS,
    );

    expect(result).toMatchObject({
      schedule: { noticeStartMs: NOTICE_START_MS },
    });
  });

  it("starts the notice no later than an early switch", () => {
    const switchAt = "2026-12-04T00:00:00Z";
    const result = parsePosSwitch({ switchAt }, ISSUED_AT_MS);

    expect(result).toMatchObject({
      schedule: { noticeStartMs: Date.parse(switchAt) },
    });
  });

  it("reads switchAt null as postponed", () => {
    expect(parsePosSwitch({ switchAt: null }, ISSUED_AT_MS)).toEqual({
      kind: PosSwitchKind.OVERRIDE,
      schedule: { noticeStartMs: NOTICE_START_MS, switchAtMs: null },
    });
  });

  it.each([
    ["not an object", "2027-02-01T00:00:00Z"],
    ["an array", []],
    ["switchAt missing", {}],
    ["switchAt not ISO", { switchAt: "Feb 1 2027" }],
    ["switchAt a date only", { switchAt: "2027-02-01" }],
    ["switchAt without a zone", { switchAt: "2027-02-01T00:00:00" }],
    ["switchAt impossible", { switchAt: "2027-02-31T00:00:00Z" }],
    ["switchAt a number", { switchAt: 1_800_000_000_000 }],
    [
      "switchAt over 2 years after issuedAt",
      { switchAt: new Date(ISSUED_AT_MS + 731 * DAY_MS).toISOString() },
    ],
    [
      "switchAt over 30 days before issuedAt",
      { switchAt: new Date(ISSUED_AT_MS - 31 * DAY_MS).toISOString() },
    ],
    [
      "noticeStartAt after switchAt",
      {
        switchAt: "2027-02-01T00:00:00Z",
        noticeStartAt: "2027-02-02T00:00:00Z",
      },
    ],
    ["noticeStartAt not ISO", { switchAt: null, noticeStartAt: "tomorrow" }],
  ])("is invalid when %s", (_case, raw) => {
    expect(parsePosSwitch(raw, ISSUED_AT_MS).kind).toBe(PosSwitchKind.INVALID);
  });
});

describe("isStoredPosSwitch", () => {
  const schedule = { noticeStartMs: 1, switchAtMs: 2 };

  it.each([
    { issuedAtMs: ISSUED_AT_MS, schedule },
    {
      issuedAtMs: ISSUED_AT_MS,
      schedule: { noticeStartMs: 1, switchAtMs: null },
    },
    { issuedAtMs: ISSUED_AT_MS, schedule: null },
  ])("accepts %j", (value) => {
    expect(isStoredPosSwitch(value)).toBe(true);
  });

  it.each([
    null,
    "x",
    { schedule },
    { issuedAtMs: "1", schedule },
    { issuedAtMs: ISSUED_AT_MS, schedule: { noticeStartMs: 3, switchAtMs: 2 } },
    { issuedAtMs: ISSUED_AT_MS, schedule: { noticeStartMs: 1 } },
  ])("rejects %j", (value) => {
    expect(isStoredPosSwitch(value)).toBe(false);
  });
});
