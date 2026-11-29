import { beforeEach, describe, expect, it, vi } from "vitest";
import { app, type BrowserWindow, type Input } from "electron";
import { guardWindowShortcuts } from "./windowShortcuts";

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({ app: { isPackaged: true } }));

type Keys = Partial<Pick<Input, "control" | "meta" | "shift" | "alt">>;

function fakeWindow() {
  let onInput: (
    event: { preventDefault: () => void },
    input: Input,
  ) => void = () => {};
  let isDevToolsOpen = false;
  const webContents = {
    on: vi.fn((_event: string, listener: typeof onInput) => {
      onInput = listener;
    }),
    isDevToolsOpened: () => isDevToolsOpen,
    openDevTools: vi.fn(() => {
      isDevToolsOpen = true;
    }),
    closeDevTools: vi.fn(() => {
      isDevToolsOpen = false;
    }),
  };
  guardWindowShortcuts({ webContents } as unknown as BrowserWindow);

  /** Presses a key; @returns whether the guard swallowed it. */
  const press = (code: string, keys: Keys = {}, type = "keyDown"): boolean => {
    const event = { preventDefault: vi.fn() };
    onInput(event, {
      type,
      code,
      control: false,
      meta: false,
      shift: false,
      alt: false,
      ...keys,
    } as Input);
    return event.preventDefault.mock.calls.length > 0;
  };
  return { press, webContents };
}

const DEV_ONLY_KEYS: [string, string, Keys][] = [
  ["Ctrl+R", "KeyR", { control: true }],
  ["Cmd+R", "KeyR", { meta: true }],
  ["Ctrl+Shift+R", "KeyR", { control: true, shift: true }],
  ["F5", "F5", {}],
  ["Ctrl+Shift+I", "KeyI", { control: true, shift: true }],
  ["Alt+Cmd+I", "KeyI", { alt: true, meta: true }],
];

const ZOOM_KEYS: [string, string, Keys][] = [
  ["Ctrl+Minus", "Minus", { control: true }],
  ["Cmd+Shift+Equal", "Equal", { meta: true, shift: true }],
];

describe("guardWindowShortcuts in a packaged build", () => {
  beforeEach(() => {
    Object.assign(app, { isPackaged: true });
  });

  it.each(DEV_ONLY_KEYS)("swallows %s", (_label, code, keys) => {
    const { press, webContents } = fakeWindow();

    expect(press(code, keys)).toBe(true);
    expect(webContents.openDevTools).not.toHaveBeenCalled();
  });

  it("never opens DevTools on F12", () => {
    const { press, webContents } = fakeWindow();

    press("F12");

    expect(webContents.openDevTools).not.toHaveBeenCalled();
  });

  it.each(ZOOM_KEYS)("swallows %s", (_label, code, keys) => {
    expect(fakeWindow().press(code, keys)).toBe(true);
  });

  it("leaves other keys and key-up events alone", () => {
    const { press } = fakeWindow();

    expect(press("KeyR")).toBe(false);
    expect(press("KeyC", { control: true })).toBe(false);
    expect(press("KeyR", { control: true }, "keyUp")).toBe(false);
  });
});

describe("guardWindowShortcuts when unpackaged (development)", () => {
  beforeEach(() => {
    Object.assign(app, { isPackaged: false });
  });

  it("toggles DevTools on F12", () => {
    const { press, webContents } = fakeWindow();

    press("F12");
    expect(webContents.openDevTools).toHaveBeenCalledWith({ mode: "undocked" });

    press("F12");
    expect(webContents.closeDevTools).toHaveBeenCalledOnce();
  });

  it.each(DEV_ONLY_KEYS)("lets %s through", (_label, code, keys) => {
    expect(fakeWindow().press(code, keys)).toBe(false);
  });

  it.each(ZOOM_KEYS)("still swallows %s", (_label, code, keys) => {
    expect(fakeWindow().press(code, keys)).toBe(true);
  });
});
