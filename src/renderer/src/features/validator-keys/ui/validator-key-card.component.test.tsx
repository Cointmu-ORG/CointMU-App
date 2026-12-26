// @vitest-environment jsdom
import { act, StrictMode, type JSX } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ValidatorKeyInfo,
  ValidatorKeysApi,
  ValidatorKeySummary,
} from "@bridge/validator-keys";
import { KeyPasswordRow } from "./key-password-row.component";
import { ValidatorKeyCard } from "./validator-key-card.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}(${Object.values(options).join("|")})` : key,
    i18n: { language: "en" },
  }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PUBKEY = `0x${"ab".repeat(48)}`;
const WORDS = Array.from({ length: 24 }, (_, i) => `secretword${i + 1}`);
const KEY: ValidatorKeyInfo = {
  pubkey: PUBKEY,
  origin: "created",
  state: "active-here",
  passwordStorage: "safe-storage",
  slashingProtection: "new-key",
  exitSentAtMs: null,
};

const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });

describe("validator key UI", () => {
  let host: HTMLDivElement;
  let root: Root;
  let summary: ValidatorKeySummary;
  let api: { [K in keyof ValidatorKeysApi]: ReturnType<typeof vi.fn> };

  const text = (): string => document.body.textContent ?? "";
  const button = (label: string): HTMLButtonElement => {
    const found = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === label,
    );
    if (!found) throw new Error(`no button ${label} in: ${text()}`);
    return found;
  };
  const click = (label: string): Promise<void> =>
    act(async () => button(label).click());
  async function type(input: HTMLInputElement, value: string): Promise<void> {
    await act(async () => {
      const proto = HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const inputs = (kind: string): HTMLInputElement[] => [
    ...document.querySelectorAll<HTMLInputElement>(`input[type=${kind}]`),
  ];
  const render = (element: JSX.Element): Promise<void> =>
    act(async () => root.render(<StrictMode>{element}</StrictMode>));

  beforeEach(() => {
    summary = { key: null, isSupported: true, noSigningMinutes: 7 };
    api = {
      getSummary: vi.fn(() => ok(summary)),
      beginCreate: vi.fn(() =>
        ok({ words: WORDS, checkPositions: [2, 9, 20] }),
      ),
      confirmCreate: vi.fn(() => {
        summary = { ...summary, key: KEY };
        return ok(PUBKEY);
      }),
      cancelCreate: vi.fn(() => ok(undefined)),
      pickKeystore: vi.fn(() => ok(PUBKEY)),
      pickSlashingFile: vi.fn(() => ok(true)),
      importKey: vi.fn(() => ok(PUBKEY)),
      cancelImport: vi.fn(() => ok(undefined)),
      exportSlashing: vi.fn(() => ok(true)),
      getRunState: vi.fn(async () => null),
      onRunState: vi.fn(() => () => undefined),
      takeSleepMs: vi.fn(async () => null),
      onSleepReport: vi.fn(() => () => undefined),
      confirmOtherStopped: vi.fn(() => ok(undefined)),
      moveOut: vi.fn(() => ok(true)),
    };
    window.api = { validatorKeys: api } as unknown as typeof window.api;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    window.api = undefined as unknown as typeof window.api;
  });

  it.each([
    ["active-here", true],
    ["held", false],
    ["blocked", false],
  ] as const)("deposit of a key that is %s: %s", async (state, isShown) => {
    summary = { ...summary, key: { ...KEY, state } };
    await render(<ValidatorKeyCard deposit="deposit-slot" />);

    expect(text()).toContain(PUBKEY);
    expect(text().includes("deposit-slot")).toBe(isShown);
  });

  it("warns that validators are beta before a key is created or imported", async () => {
    await render(<ValidatorKeyCard />);

    expect(text()).toContain("staking:beta.badge");
    expect(document.querySelector("[role=alert]")?.textContent).toBe(
      "staking:beta.titlestaking:beta.body",
    );
  });

  it("keeps the beta badge on a key that exists", async () => {
    summary = { ...summary, key: KEY };
    await render(<ValidatorKeyCard />);

    expect(text()).toContain("staking:beta.badge");
  });

  describe("create", () => {
    it("shows the 24 words once, then only asks for 3 of them", async () => {
      await render(<ValidatorKeyCard />);
      await click("staking:keys.create");
      for (const word of WORDS) expect(text()).toContain(word);

      await click("staking:keys.writtenDown");

      expect(document.body.innerHTML).not.toContain("secretword");
      expect(text()).toContain("staking:keys.wordLabel(3)");
      expect(text()).toContain("staking:keys.wordLabel(10)");
      expect(text()).toContain("staking:keys.wordLabel(21)");
    });

    it("creates the key, then offers the backup and shows the key", async () => {
      await render(<ValidatorKeyCard />);
      await click("staking:keys.create");
      await click("staking:keys.writtenDown");
      const fields = inputs("text");
      await type(fields[0], "a");
      await type(fields[1], "b");
      expect(button("staking:keys.checkAction").disabled).toBe(true);
      await type(fields[2], "c");
      await click("staking:keys.checkAction");

      expect(api.confirmCreate).toHaveBeenCalledWith(["a", "b", "c"]);
      expect(text()).toContain("staking:keys.rebuild");
      await click("staking:keys.exportAction");
      expect(api.exportSlashing).toHaveBeenCalledOnce();
      expect(text()).toContain("staking:keys.exported");
      await click("staking:keys.done");
      expect(text()).toContain(PUBKEY);
      expect(text()).toContain("staking:keys.state.active-here(7)");
    });

    it("says that the words are wrong and keeps the form", async () => {
      api.confirmCreate.mockResolvedValue({ ok: false, code: "CHECK_FAILED" });
      await render(<ValidatorKeyCard />);
      await click("staking:keys.create");
      await click("staking:keys.writtenDown");
      for (const field of inputs("text")) await type(field, "x");
      await click("staking:keys.checkAction");

      expect(text()).toContain("staking:keys.error.CHECK_FAILED");
      expect(inputs("text")).toHaveLength(3);
    });

    it("drops the mnemonic in main when the dialog closes or the page goes", async () => {
      await render(<ValidatorKeyCard />);
      await click("staking:keys.create");
      api.cancelCreate.mockClear();
      await click("staking:keys.cancel");
      expect(api.cancelCreate).toHaveBeenCalledOnce();

      await click("staking:keys.create");
      api.cancelCreate.mockClear();
      await render(<p>another page</p>);
      expect(api.cancelCreate).toHaveBeenCalledOnce();
      expect(document.body.innerHTML).not.toContain("secretword");
    });
  });

  describe("import", () => {
    const importButton = (): HTMLButtonElement =>
      button("staking:keys.importAction");

    it("needs a keystore, its password, and a slashing file or the confirmation", async () => {
      await render(<ValidatorKeyCard />);
      await click("staking:keys.import");
      expect(importButton().disabled).toBe(true);
      await click("staking:keys.pickKeystore");
      await type(inputs("password")[0], "pw");
      expect(importButton().disabled).toBe(true);

      await act(async () => inputs("checkbox")[0].click());
      expect(importButton().disabled).toBe(false);
      await click("staking:keys.importAction");

      expect(api.importKey).toHaveBeenCalledWith({
        password: "pw",
        isWithoutSlashingFile: true,
      });
    });

    it("takes the slashing file in place of the confirmation", async () => {
      await render(<ValidatorKeyCard />);
      await click("staking:keys.import");
      await click("staking:keys.pickKeystore");
      await type(inputs("password")[0], "pw");
      await click("staking:keys.pickSlashing");

      expect(inputs("checkbox")).toHaveLength(0);
      await click("staking:keys.importAction");

      expect(api.importKey).toHaveBeenCalledWith({
        password: "pw",
        isWithoutSlashingFile: false,
      });
    });

    it("says what went wrong and lets the user try again", async () => {
      api.importKey.mockResolvedValue({ ok: false, code: "WRONG_PASSWORD" });
      await render(<ValidatorKeyCard />);
      await click("staking:keys.import");
      await click("staking:keys.pickKeystore");
      await click("staking:keys.pickSlashing");
      await type(inputs("password")[0], "pw");
      await click("staking:keys.importAction");

      expect(text()).toContain("staking:keys.error.WRONG_PASSWORD");
      expect(importButton().disabled).toBe(false);
    });

    it("forgets the picked files in main when the dialog closes", async () => {
      await render(<ValidatorKeyCard />);
      await click("staking:keys.import");
      api.cancelImport.mockClear();
      await click("staking:keys.cancel");

      expect(api.cancelImport).toHaveBeenCalledOnce();
    });
  });

  describe("summary", () => {
    it("says that an imported key does not run yet", async () => {
      summary = {
        ...summary,
        key: {
          ...KEY,
          origin: "imported",
          state: "held",
          slashingProtection: "file",
        },
      };
      await render(<ValidatorKeyCard />);

      expect(text()).toContain("staking:keys.state.held");
      expect(text()).toContain("staking:keys.exportAction");
      expect(text()).not.toContain("staking:keys.create");
    });

    it("offers no export of a history the app does not know", async () => {
      summary = {
        ...summary,
        key: {
          ...KEY,
          origin: "imported",
          state: "held",
          slashingProtection: "confirmed-none",
        },
      };
      await render(<ValidatorKeyCard />);

      expect(text()).not.toContain("staking:keys.exportAction");
    });

    it("offers nothing on a network without validators", async () => {
      summary = { key: null, isSupported: false, noSigningMinutes: 0 };
      await render(<ValidatorKeyCard />);

      expect(text()).toContain("staking:keys.unsupported");
      expect(text()).not.toContain("staking:keys.create");
    });

    it("shows a read failure, not an offer to create a key", async () => {
      api.getSummary.mockResolvedValue({ ok: false, code: "UNKNOWN" });
      await render(<ValidatorKeyCard />);

      expect(text()).toContain("staking:keys.error.UNKNOWN");
      expect(text()).not.toContain("staking:keys.create");
    });
  });

  describe("KeyPasswordRow", () => {
    it.each(["safe-storage", "file"] as const)(
      "states where the password is kept: %s",
      async (passwordStorage) => {
        summary = { ...summary, key: { ...KEY, passwordStorage } };
        await render(<KeyPasswordRow />);

        expect(text()).toContain(
          `settings:networkSettings.keyPassword.${passwordStorage}`,
        );
      },
    );

    it("shows nothing without a key", async () => {
      await render(<KeyPasswordRow />);

      expect(host.innerHTML).toBe("");
    });
  });
});
