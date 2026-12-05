import { beforeEach, describe, expect, it } from "vitest";
import { useDisplayPrefs, TimeFormat } from "@/shared/model";
import { formatBalance, formatWeiBalance } from "@/shared/api/rpc.client";
import { formatDateTime, formatTime } from "./time.util";
import {
  cmuInputValue,
  formatCmu,
  formatGweiAsCmu,
  formatSignedCmu,
  parseCmu,
} from "./formatters";

// 2026-11-05 13:05:09 UTC.
const AFTERNOON_MS = Date.UTC(2026, 10, 5, 13, 5, 9);
const WEI = 1_284_673_901_234_567_890_123n;

describe("balance decimals", () => {
  beforeEach(() => {
    useDisplayPrefs.getState().resetDisplayPrefs();
  });

  it("shows two decimals by default", () => {
    expect(formatBalance(1284.6789)).toBe("1,284.68");
    expect(formatWeiBalance(WEI)).toBe("1,284.67");
  });

  it("shows the chosen number of decimals", () => {
    useDisplayPrefs.getState().setBalanceDecimals(6);

    expect(formatBalance(1284.6789)).toBe("1,284.678900");
    expect(formatWeiBalance(WEI)).toBe("1,284.673901");
  });

  it("shows the exact wei amount with Full, at least two decimals", () => {
    useDisplayPrefs.getState().setBalanceDecimals("full");

    expect(formatWeiBalance(WEI)).toBe("1,284.673901234567890123");
    expect(formatWeiBalance(5n * 10n ** 18n)).toBe("5.00");
    expect(formatWeiBalance(0n)).toBe("0.00");
  });
});

describe("time format", () => {
  beforeEach(() => {
    useDisplayPrefs.getState().resetDisplayPrefs();
  });

  it("follows the language when automatic", () => {
    expect(formatTime(AFTERNOON_MS, "de")).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(formatTime(AFTERNOON_MS, "en-US")).toMatch(/[AP]M$/);
  });

  it("forces the 12- or 24-hour clock in any language", () => {
    useDisplayPrefs.getState().setTimeFormat(TimeFormat.H24);
    expect(formatTime(AFTERNOON_MS, "en-US")).not.toMatch(/[AP]M/);
    expect(formatDateTime(AFTERNOON_MS, "en-US")).not.toMatch(/[AP]M/);

    useDisplayPrefs.getState().setTimeFormat(TimeFormat.H12);
    expect(formatTime(AFTERNOON_MS, "en-US")).toMatch(/[AP]M$/);
  });
});

const CMU = 10n ** 18n;

describe("formatCmu", () => {
  it.each([
    [1024n * CMU + 18n * 10n ** 16n, "1,024.18"],
    [0n, "0.00"],
    [10n ** 16n, "0.01"],
    [-19n * 10n ** 16n, "-0.19"],
  ])("formats %s wei as %s", (wei, text) => {
    expect(formatCmu(wei)).toBe(text);
  });

  it.each([
    [-894n * 10n ** 12n, "-0.000894"],
    [894_420n * 10n ** 9n, "0.000894"],
    [5n * 10n ** 15n, "0.005"],
    [4n * 10n ** 15n, "0.004"],
    [123_456n * 10n ** 9n, "0.000123"],
    [9_999_999n * 10n ** 9n, "0.01"],
  ])("keeps small amount %s wei visible as %s", (wei, text) => {
    expect(formatCmu(wei)).toBe(text);
  });

  it("shows amounts under 0.000001 CMU as a bound, never 0.00", () => {
    expect(formatCmu(1n)).toBe("< 0.000001");
    expect(formatCmu(-1n)).toBe("> -0.000001");
    expect(formatCmu(499_999_999_999n)).toBe("< 0.000001");
  });

  it("rounds to exactly the decimals asked for", () => {
    expect(formatCmu(5n * 10n ** 15n, 2)).toBe("0.01");
    expect(formatCmu(4n * 10n ** 15n, 2)).toBe("0.00");
    expect(formatCmu(-1n, 2)).toBe("0.00");
    expect(formatCmu(1500n * CMU, 0)).toBe("1,500");
  });

  it("marks gains with a plus", () => {
    expect(formatSignedCmu(42n * 10n ** 16n)).toBe("+0.42");
    expect(formatSignedCmu(0n)).toBe("0.00");
    expect(formatSignedCmu(15_000n * 10n ** 9n, 6)).toBe("+0.000015");
    expect(formatSignedCmu(3n * 10n ** 15n)).toBe("+0.003");
    expect(formatSignedCmu(-894n * 10n ** 12n)).toBe("-0.000894");
    expect(formatSignedCmu(1n)).toBe("< +0.000001");
  });

  it("formats gwei from the beacon API", () => {
    expect(formatGweiAsCmu(32_000_002_784n)).toBe("32.00");
    expect(formatGweiAsCmu(894_420n)).toBe("0.000894");
    expect(formatGweiAsCmu(-894_420n)).toBe("-0.000894");
  });
});

describe("parseCmu", () => {
  it.each([
    ["500", 500n * CMU],
    ["0.5", 5n * 10n ** 17n],
    [" 1.000000000000000001 ", CMU + 1n],
  ])("reads %j", (input, wei) => {
    expect(parseCmu(input)).toBe(wei);
  });

  it.each(["", "1,5", "-1", "1e3", ".5", "1.", "0.0000000000000000001", "abc"])(
    "rejects %j",
    (input) => {
      expect(parseCmu(input)).toBeNull();
    },
  );

  it("round-trips through the input value", () => {
    const wei = 291n * CMU + 84n * 10n ** 16n;

    expect(cmuInputValue(wei)).toBe("291.84");
    expect(parseCmu(cmuInputValue(wei))).toBe(wei);
  });
});
