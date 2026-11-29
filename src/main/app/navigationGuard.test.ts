import { EventEmitter } from "node:events";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shell, type WebContents } from "electron";
import { guardNavigation, isAppUrl } from "./navigationGuard";

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({
  shell: { openExternal: vi.fn(() => Promise.resolve()) },
}));

const INDEX_PATH = "/opt/CointMU/resources/app.asar/out/renderer/index.html";
const PACKAGED_URL = pathToFileURL(INDEX_PATH).href;
const DEV_URL = "http://localhost:5173";

const DENIED = [
  "http://github.com/Cointmu-ORG/CointMU-App",
  "file:///etc/passwd",
  "file:///opt/CointMU/resources/app.asar/out/renderer/other.html",
  "file:///opt/CointMU/resources/app.asar/out/renderer/../../../evil.html",
  "file://server/opt/CointMU/resources/app.asar/out/renderer/index.html",
  "javascript:alert(1)",
  "https://evil.example/",
  "https://github.com.evil.example/",
  "smb://evil.example/share",
  "cointmu://open",
  "http://localhost:5174/",
];

interface FakeEvent {
  readonly url: string;
  readonly preventDefault: ReturnType<typeof vi.fn>;
}

/** A webContents with the guard on it; emit() returns the event it fired. */
function guarded(appUrl: string) {
  const contents = new EventEmitter();
  guardNavigation(contents as unknown as WebContents, appUrl);
  return (name: string, url = ""): FakeEvent => {
    const event = { url, preventDefault: vi.fn() };
    contents.emit(name, event);
    return event;
  };
}

describe("isAppUrl", () => {
  it.each([
    PACKAGED_URL,
    `${PACKAGED_URL}#/settings`,
    `${PACKAGED_URL}?x=1`,
    "file:///opt/CointMU/resources/app.asar/out/renderer/./index.html",
  ])("is true for the packaged index.html: %s", (url) => {
    expect(isAppUrl(url, PACKAGED_URL)).toBe(true);
  });

  it.each([DEV_URL, `${DEV_URL}/`, `${DEV_URL}/src/main.tsx#x`])(
    "is true for the dev server's origin: %s",
    (url) => {
      expect(isAppUrl(url, DEV_URL)).toBe(true);
    },
  );

  it.each(DENIED)("is false for %j", (url) => {
    expect(isAppUrl(url, PACKAGED_URL)).toBe(false);
    expect(isAppUrl(url, DEV_URL)).toBe(false);
  });

  it("is false for the packaged file under the dev server", () => {
    expect(isAppUrl(PACKAGED_URL, DEV_URL)).toBe(false);
  });
});

describe.each(["will-navigate", "will-redirect"])("%s", (name) => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it.each([
    [PACKAGED_URL, PACKAGED_URL],
    [`${PACKAGED_URL}#/wallet`, PACKAGED_URL],
    [`${DEV_URL}/`, DEV_URL],
  ])("lets the window go to the app: %s", (url, appUrl) => {
    const event = guarded(appUrl)(name, url);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(shell.openExternal).not.toHaveBeenCalled();
  });

  it("keeps the window on the app and opens an allowed link in the browser", () => {
    const url = "https://github.com/Cointmu-ORG/CointMU-App/releases";

    const event = guarded(PACKAGED_URL)(name, url);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith(url);
  });

  it.each(DENIED)("denies %j and opens nothing", (url) => {
    const event = guarded(PACKAGED_URL)(name, url);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(shell.openExternal).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledOnce();
  });
});

describe("will-attach-webview", () => {
  it("is refused", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const event = guarded(PACKAGED_URL)("will-attach-webview");

    expect(event.preventDefault).toHaveBeenCalledOnce();
  });
});
