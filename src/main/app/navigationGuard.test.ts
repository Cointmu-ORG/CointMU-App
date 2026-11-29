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

/**
 * A webContents with the guard on it, before its first load commits.
 * emit() returns the event it fired; getURL() answers chromiumUrl.
 */
function guardedWindow(loadingUrl: string) {
  const contents = Object.assign(new EventEmitter(), {
    chromiumUrl: loadingUrl,
    getURL: () => contents.chromiumUrl,
  });
  guardNavigation(contents as unknown as WebContents, loadingUrl);
  const emit = (name: string, url = ""): FakeEvent => {
    const event = { url, preventDefault: vi.fn() };
    contents.emit(name, event);
    return event;
  };
  /** The main frame commits a load of url, as Chromium writes it. */
  const commit = (url: string): void => {
    contents.chromiumUrl = url;
    contents.emit("did-navigate", {}, url);
  };
  return { emit, commit };
}

const guarded = (loadingUrl: string) => guardedWindow(loadingUrl).emit;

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

// loadFile's path goes through Node on the way in and comes back from
// Chromium canonicalized: an uppercase drive letter, %20 and UTF-8 escapes.
describe.each([
  [
    "a lowercase drive letter and Program Files",
    "c:\\Program Files\\CointMU\\resources\\app.asar\\out\\renderer\\index.html",
    "file:///C:/Program%20Files/CointMU/resources/app.asar/out/renderer/index.html",
  ],
  [
    "a non-ASCII user name",
    "c:\\Users\\Rizkí Ramadhan\\AppData\\Local\\Programs\\CointMU\\resources\\app.asar\\out\\renderer\\index.html",
    "file:///C:/Users/Rizk%C3%AD%20Ramadhan/AppData/Local/Programs/CointMU/resources/app.asar/out/renderer/index.html",
  ],
])("on Windows with %s", (_label, indexPath, chromiumUrl) => {
  const loadingUrl = pathToFileURL(indexPath, { windows: true }).href;
  const otherFile = chromiumUrl.replace("index.html", "other.html");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("the URL main computes is not the one Chromium holds", () => {
    expect(loadingUrl).not.toBe(chromiumUrl);
    expect(isAppUrl(chromiumUrl, loadingUrl)).toBe(false);
  });

  it.each(["will-navigate", "will-redirect"])(
    "%s to the app is allowed once the first load committed",
    (name) => {
      const window = guardedWindow(loadingUrl);
      window.commit(chromiumUrl);

      for (const url of [chromiumUrl, `${chromiumUrl}#/wallet`]) {
        expect(window.emit(name, url).preventDefault).not.toHaveBeenCalled();
      }
      expect(shell.openExternal).not.toHaveBeenCalled();
    },
  );

  it.each([
    otherFile,
    "file:///C:/Windows/System32/cmd.exe",
    "file://server/share/index.html",
    "http://github.com/",
    "javascript:alert(1)",
    "https://evil.example/",
  ])("still denies %j after the first load", (url) => {
    const window = guardedWindow(loadingUrl);
    window.commit(chromiumUrl);

    expect(window.emit("will-navigate", url).preventDefault).toHaveBeenCalled();
    expect(shell.openExternal).not.toHaveBeenCalled();
  });

  it("still opens an allowed link in the browser after the first load", () => {
    const window = guardedWindow(loadingUrl);
    window.commit(chromiumUrl);
    const url = "https://github.com/Cointmu-ORG/CointMU-App";

    expect(window.emit("will-navigate", url).preventDefault).toHaveBeenCalled();
    expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith(url);
  });

  it("keeps the first load's URL when a later load commits elsewhere", () => {
    const window = guardedWindow(loadingUrl);
    window.commit(chromiumUrl);
    window.commit(otherFile);

    expect(
      window.emit("will-navigate", otherFile).preventDefault,
    ).toHaveBeenCalled();
    expect(
      window.emit("will-navigate", chromiumUrl).preventDefault,
    ).not.toHaveBeenCalled();
  });
});
