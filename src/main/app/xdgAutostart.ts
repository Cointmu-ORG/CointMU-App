/** Start at login on Linux: one XDG autostart entry (design 3.7, N16). */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

const ENTRY_NAME = "cointmu.desktop";
/** Desktops write one of these when the user turns an entry off. */
const DISABLED_LINE =
  /^\s*(Hidden\s*=\s*true|X-GNOME-Autostart-enabled\s*=\s*false)\s*$/im;

/**
 * @param env - The process environment.
 * @param home - The user's home folder.
 * @returns The path of the app's autostart entry.
 */
export function autostartFilePath(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string {
  const stored = env["XDG_CONFIG_HOME"];
  // The base directory spec: a relative path is invalid and ignored.
  const config =
    stored !== undefined && isAbsolute(stored) ? stored : join(home, ".config");
  return join(config, "autostart", ENTRY_NAME);
}

/**
 * How a quoted `Exec` argument writes its special characters. The desktop
 * entry spec escapes twice: a backslash inside the quotes, and each backslash
 * again as in any string value. `%` starts a field code, so it is doubled.
 */
const EXEC_ESCAPES: Readonly<Record<string, string>> = {
  '"': '\\\\"',
  "`": "\\\\`",
  $: "\\\\$",
  "\\": "\\\\\\\\",
  "%": "%%",
};

function quoteExec(program: string): string {
  if (/[\r\n]/.test(program)) {
    throw new Error("The program path has a line break");
  }
  return `"${program.replace(/["`$\\%]/g, (char) => EXEC_ESCAPES[char] ?? char)}"`;
}

/**
 * @param file - From autostartFilePath.
 * @returns True when the entry exists and the user has not turned it off.
 */
export function isAutostartEnabled(file: string): boolean {
  try {
    return !DISABLED_LINE.test(readFileSync(file, "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
}

/**
 * Writes the entry, over an older one.
 * @param file - From autostartFilePath.
 * @param program - The file to start: the AppImage or the executable.
 */
export function writeAutostart(file: string, program: string): void {
  const lines = [
    "[Desktop Entry]",
    "Type=Application",
    "Name=CointMU",
    `Exec=${quoteExec(program)}`,
    "Terminal=false",
    "",
  ];
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, lines.join("\n"));
}

/** @param file - From autostartFilePath; a missing entry is fine. */
export function removeAutostart(file: string): void {
  rmSync(file, { force: true });
}
