import { describe, expect, it } from "vitest";
import de from "../../../locales/de/settings.json";
import en from "../../../locales/en/settings.json";
import es from "../../../locales/es/settings.json";
import id from "../../../locales/id/settings.json";
import ja from "../../../locales/ja/settings.json";
import ru from "../../../locales/ru/settings.json";
import zh from "../../../locales/zh/settings.json";

// Doc 3.3: an offline validator misses its duties; it never "signs nothing".
const NOTHING: Record<string, RegExp> = {
  de: /nichts/i,
  en: /nothing/i,
  es: /nada/i,
  id: /apa pun|apa-apa/i,
  ja: /何も/,
  ru: /ничего/i,
  zh: /什么都|不签/,
};
const SETTINGS = { de, en, es, id, ja, ru, zh };

describe("node mode confirmation", () => {
  it.each(Object.entries(SETTINGS))(
    "the confirmation never says the validator signs nothing (%s)",
    (lang, settings) => {
      const body = settings.networkSettings.nodeMode.confirmBody;

      expect(body).not.toMatch(NOTHING[lang]);
      expect(body.length).toBeGreaterThan(0);
    },
  );

  it("addresses the Indonesian reader as Anda", () => {
    const { nodeMode } = id.networkSettings;

    expect(nodeMode.confirmBody).toContain("Anda");
    expect(JSON.stringify(nodeMode)).not.toMatch(/\b(kamu|kau)\b/i);
  });
});
