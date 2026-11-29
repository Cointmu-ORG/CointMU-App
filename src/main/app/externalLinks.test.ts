import { beforeEach, describe, expect, it, vi } from "vitest";
import { shell, type HandlerDetails } from "electron";
import { isAllowedExternalUrl, openExternalLink } from "./externalLinks";

// The real module downloads the Electron binary on first require (#74).
vi.mock("electron", () => ({
  shell: { openExternal: vi.fn(() => Promise.resolve()) },
}));

const ALLOWED = [
  "https://github.com/Cointmu-ORG/CointMU-App",
  "https://github.com/Cointmu-ORG/CointMU-App/issues/new",
  "https://github.com/Cointmu-ORG/CointMU-App/releases/tag/v1.9.4",
  "https://docs.cointmu.net",
  "https://docs.cointmu.net/guide?x=1#y",
];

const REFUSED = [
  "http://github.com/Cointmu-ORG/CointMU-App",
  "http://docs.cointmu.net",
  "file:///etc/passwd",
  "file://server/share/app.exe",
  "javascript:alert(1)",
  "smb://evil.example/share",
  "cointmu://open",
  "ms-msdt:/id PCWDiagnostic",
  "vscode://file/etc/passwd",
  "data:text/html,<script>alert(1)</script>",
  "https://evil.example/",
  "https://github.com.evil.example/",
  "https://evil.example@github.com/",
  "https://user:pass@github.com/",
  "https://github.com:8443/",
  "https://raw.githubusercontent.com/x",
  "not a url",
  "",
];

const open = (url: string): unknown =>
  openExternalLink({ url } as HandlerDetails);

describe("isAllowedExternalUrl", () => {
  it.each(ALLOWED)("allows %s", (url) => {
    expect(isAllowedExternalUrl(url)).toBe(true);
  });

  it.each(REFUSED)("refuses %j", (url) => {
    expect(isAllowedExternalUrl(url)).toBe(false);
  });
});

describe("openExternalLink", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it.each(ALLOWED)("hands %s to the browser and opens no window", (url) => {
    expect(open(url)).toEqual({ action: "deny" });
    expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith(url);
  });

  it.each(REFUSED)("logs and denies %j without opening it", (url) => {
    expect(open(url)).toEqual({ action: "deny" });
    expect(shell.openExternal).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledOnce();
  });
});
