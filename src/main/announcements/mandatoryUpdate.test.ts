import { describe, expect, it } from "vitest";
import { NetworkId } from "../network/networkProfiles";
import {
  parseMandatoryUpdate,
  selectMandatoryUpdate,
  type MandatoryUpdateItem,
} from "./mandatoryUpdate";

const DEADLINE = "2027-03-01T00:00:00+07:00";

const rawItem = (overrides: Record<string, unknown> = {}) => ({
  id: "m1",
  type: "mandatory-update",
  minAppVersion: "2.1.0",
  profile: "mainnet",
  deadline: DEADLINE,
  ...overrides,
});

const item = (
  overrides: Partial<MandatoryUpdateItem> = {},
): MandatoryUpdateItem => ({
  minAppVersion: "2.1.0",
  profile: NetworkId.MAINNET,
  deadlineMs: Date.parse(DEADLINE),
  ...overrides,
});

describe("parseMandatoryUpdate", () => {
  it("reads version, profile and deadline, and nothing else", () => {
    const parsed = parseMandatoryUpdate(
      rawItem({ link: "https://evil.example/", title: "Hi" }),
    );

    expect(parsed).toEqual(item());
  });

  it.each([
    ["not an object", "mandatory-update"],
    ["null", null],
    ["another type", rawItem({ type: "update" })],
    ["a version that is not X.Y.Z", rawItem({ minAppVersion: "2.1" })],
    ["no version", rawItem({ minAppVersion: undefined })],
    ["an unknown profile", rawItem({ profile: "testnet" })],
    ["no deadline", rawItem({ deadline: undefined })],
    ["a deadline that is not a time", rawItem({ deadline: "soon" })],
  ])("drops %s", (_label, raw) => {
    expect(parseMandatoryUpdate(raw)).toBeNull();
  });
});

describe("selectMandatoryUpdate", () => {
  const viewer = { profile: NetworkId.MAINNET, appVersion: "2.0.9" };

  it("picks an item for this profile that needs a newer app", () => {
    expect(selectMandatoryUpdate([item()], viewer)).toEqual({
      minAppVersion: "2.1.0",
      deadlineMs: Date.parse(DEADLINE),
    });
  });

  it.each([
    ["the other profile", [item({ profile: NetworkId.DEVNET })], "2.0.9"],
    ["an app at the version", [item()], "2.1.0"],
    ["a newer app", [item()], "2.2.0"],
    ["an empty feed", [], "2.0.9"],
  ])("picks nothing for %s", (_label, items, appVersion) => {
    expect(selectMandatoryUpdate(items, { ...viewer, appVersion })).toBeNull();
  });

  it("picks the earliest deadline", () => {
    const later = item({ minAppVersion: "3.0.0", deadlineMs: 2_000 });
    const sooner = item({ deadlineMs: 1_000 });

    expect(selectMandatoryUpdate([later, sooner], viewer)?.deadlineMs).toBe(
      1_000,
    );
  });
});
