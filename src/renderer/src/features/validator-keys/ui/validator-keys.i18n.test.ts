import { describe, expect, it } from "vitest";
import {
  PasswordStorage,
  ValidatorKeyErrorCode,
  ValidatorKeyState,
  ValidatorRunState,
} from "@bridge/validator-keys";

const LOCALES = ["de", "en", "es", "id", "ja", "ru", "zh"] as const;

interface StakingText {
  readonly keys?: {
    readonly state?: Record<string, string>;
    readonly error?: Record<string, string>;
    readonly rebuild?: string;
  };
  readonly runState?: Record<string, string>;
  readonly beta?: Record<string, string>;
}
interface SettingsText {
  readonly networkSettings: { readonly keyPassword?: Record<string, string> };
}

const staking = import.meta.glob<StakingText>(
  "../../../locales/*/staking.json",
  { eager: true, import: "default" },
);
const settings = import.meta.glob<SettingsText>(
  "../../../locales/*/settings.json",
  { eager: true, import: "default" },
);

describe.each(LOCALES)("validator key text in %s", (locale) => {
  const keys = staking[`../../../locales/${locale}/staking.json`]?.keys;
  const rows =
    settings[`../../../locales/${locale}/settings.json`]?.networkSettings;

  it("has a text for every state, error and password place", () => {
    expect(Object.keys(keys?.state ?? {}).sort()).toEqual(
      Object.values(ValidatorKeyState).sort(),
    );
    expect(Object.keys(keys?.error ?? {}).sort()).toEqual(
      Object.values(ValidatorKeyErrorCode).sort(),
    );
    expect(rows?.keyPassword).toMatchObject(
      Object.fromEntries(
        Object.values(PasswordStorage).map((place) => [
          place,
          expect.any(String),
        ]),
      ),
    );
  });

  it("names the 24 words in the rebuild message", () => {
    expect(keys?.rebuild).toContain("24");
  });

  it("has the beta warning", () => {
    const beta = staking[`../../../locales/${locale}/staking.json`]?.beta;
    for (const key of ["badge", "title", "body"])
      expect(beta?.[key]).toBeTruthy();
  });

  it("has a text for every run state", () => {
    const text = staking[`../../../locales/${locale}/staking.json`];
    const states = Object.keys(text?.runState ?? {}).filter(
      (key) => key !== "label",
    );
    expect(states.sort()).toEqual(Object.values(ValidatorRunState).sort());
  });
});

it("speaks to the user as Anda in Indonesian", () => {
  const text = JSON.stringify(
    staking["../../../locales/id/staking.json"]?.keys ?? {},
  );
  expect(text).toContain("Anda");
  expect(text).not.toMatch(/\b(?:kamu|kau|engkau)\b/i);
});
