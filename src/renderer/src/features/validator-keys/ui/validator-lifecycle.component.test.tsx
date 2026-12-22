// @vitest-environment jsdom
import { act, StrictMode, type JSX } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ValidatorRunState,
  type ValidatorKeysApi,
} from "@bridge/validator-keys";
import { BlockedValidatorAlert } from "./blocked-alert.component";
import { MoveOutDialog } from "./move-out-dialog.component";
import { ValidatorRunStateRow } from "./run-state-row.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });

describe("validator lifecycle UI", () => {
  let host: HTMLDivElement;
  let root: Root;
  let api: Partial<{ [K in keyof ValidatorKeysApi]: ReturnType<typeof vi.fn> }>;
  let push: (state: ValidatorRunState | null) => void;

  const text = (): string => document.body.textContent ?? "";
  const button = (label: string): HTMLButtonElement => {
    const found = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === label,
    );
    if (!found) throw new Error(`no button ${label} in: ${text()}`);
    return found;
  };
  const render = (element: JSX.Element): Promise<void> =>
    act(async () => root.render(<StrictMode>{element}</StrictMode>));
  async function type(input: HTMLInputElement, value: string): Promise<void> {
    await act(async () => {
      const proto = HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const passwords = (): HTMLInputElement[] => [
    ...document.querySelectorAll<HTMLInputElement>("input[type=password]"),
  ];

  beforeEach(() => {
    push = () => undefined;
    api = {
      getRunState: vi.fn(async () => ValidatorRunState.ACTIVE),
      onRunState: vi.fn((callback) => {
        push = callback;
        return () => undefined;
      }),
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

  describe("run state row", () => {
    it.each(Object.values(ValidatorRunState))("shows %s", async (state) => {
      api.getRunState?.mockResolvedValue(state);

      await render(<ValidatorRunStateRow />);

      expect(text()).toContain(`staking:runState.${state}`);
    });

    it("shows nothing without a key, and follows what main pushes", async () => {
      api.getRunState?.mockResolvedValue(null);
      await render(<ValidatorRunStateRow />);
      expect(text()).toBe("");

      await act(async () => push(ValidatorRunState.DOPPELGANGER));

      expect(text()).toContain("staking:runState.doppelganger");
    });
  });

  describe("blocked alert", () => {
    it("shows only while the validator is blocked", async () => {
      await render(<BlockedValidatorAlert />);
      expect(text()).toBe("");

      await act(async () => push(ValidatorRunState.BLOCKED));

      expect(document.querySelector("[role=alert]")).not.toBeNull();
      expect(text()).toContain("staking:blocked.title");
    });

    it("tells main the other one stopped", async () => {
      api.getRunState?.mockResolvedValue(ValidatorRunState.BLOCKED);
      await render(<BlockedValidatorAlert />);

      await act(async () => button("staking:blocked.action").click());

      expect(api.confirmOtherStopped).toHaveBeenCalledOnce();
    });
  });

  describe("move out dialog", () => {
    const onClose = vi.fn();
    beforeEach(() => onClose.mockClear());

    it("needs a password of 8 or more, typed twice", async () => {
      await render(<MoveOutDialog onClose={onClose} />);
      const [first, second] = passwords();
      const submit = (): HTMLButtonElement =>
        button("staking:moveOut.confirmAction");

      await type(first, "1234567");
      await type(second, "1234567");
      expect(submit().disabled).toBe(true);
      expect(text()).toContain("staking:moveOut.tooShort");

      await type(first, "12345678");
      expect(submit().disabled).toBe(true);
      expect(text()).toContain("staking:moveOut.mismatch");

      await type(second, "12345678");
      expect(submit().disabled).toBe(false);
      await act(async () => submit().click());

      expect(api.moveOut).toHaveBeenCalledWith({
        password: "12345678",
        dialogText: { title: "staking:moveOut.pickFolder", filterName: "" },
      });
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("stays open and says so when no folder was picked", async () => {
      api.moveOut?.mockReturnValue(ok(false));
      await render(<MoveOutDialog onClose={onClose} />);
      for (const input of passwords()) await type(input, "12345678");

      await act(async () => button("staking:moveOut.confirmAction").click());

      expect(onClose).not.toHaveBeenCalled();
      expect(text()).toContain("staking:moveOut.notWritten");
    });

    it("shows main's code", async () => {
      api.moveOut?.mockResolvedValue({ ok: false, code: "MOVE_OUT_FAILED" });
      await render(<MoveOutDialog onClose={onClose} />);
      for (const input of passwords()) await type(input, "12345678");

      await act(async () => button("staking:moveOut.confirmAction").click());

      expect(text()).toContain("staking:keys.error.MOVE_OUT_FAILED");
    });
  });
});
