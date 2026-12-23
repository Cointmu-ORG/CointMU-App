import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  autostartFilePath,
  isAutostartEnabled,
  removeAutostart,
  writeAutostart,
} from "./xdgAutostart";

describe("XDG autostart", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cointmu-autostart-"));
    file = join(dir, "autostart", "cointmu.desktop");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("lives in the XDG config folder, or ~/.config", () => {
    expect(autostartFilePath({ XDG_CONFIG_HOME: "/cfg" }, "/home/u")).toBe(
      "/cfg/autostart/cointmu.desktop",
    );
    // The spec says to ignore a relative path.
    for (const env of [{}, { XDG_CONFIG_HOME: "" }, { XDG_CONFIG_HOME: "c" }]) {
      expect(autostartFilePath(env, "/home/u")).toBe(
        "/home/u/.config/autostart/cointmu.desktop",
      );
    }
  });

  it("writes an entry, creating the folder, and removes it", () => {
    expect(isAutostartEnabled(file)).toBe(false);

    writeAutostart(file, "/opt/CointMU/cointmu-desktop");
    expect(readFileSync(file, "utf8").split("\n")).toEqual([
      "[Desktop Entry]",
      "Type=Application",
      "Name=CointMU",
      'Exec="/opt/CointMU/cointmu-desktop"',
      "Terminal=false",
      "",
    ]);
    expect(isAutostartEnabled(file)).toBe(true);

    removeAutostart(file);
    removeAutostart(file);
    expect(isAutostartEnabled(file)).toBe(false);
  });

  it.each([
    ["/a b/app", 'Exec="/a b/app"'],
    ["/100%/app", 'Exec="/100%%/app"'],
    ['/q"/app', 'Exec="/q\\\\"/app"'],
    ["/$x`/app", 'Exec="/\\\\$x\\\\`/app"'],
    ["/b\\s/app", 'Exec="/b\\\\\\\\s/app"'],
  ])("quotes %s", (path, line) => {
    writeAutostart(file, path);
    expect(readFileSync(file, "utf8")).toContain(`${line}\n`);
  });

  it("refuses a path with a line break, which would add keys", () => {
    expect(() => writeAutostart(file, "/a\nHidden=true")).toThrow(/line break/);
  });

  it.each(["Hidden=true", "X-GNOME-Autostart-enabled=false"])(
    "counts an entry with %s as off",
    (line) => {
      writeAutostart(file, "/app");
      writeFileSync(file, `${readFileSync(file, "utf8")}${line}\n`);
      expect(isAutostartEnabled(file)).toBe(false);
    },
  );
});
