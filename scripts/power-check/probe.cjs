/**
 * CI only: an Electron main script that checks what the OS does with
 * powerSaveBlocker's prevent-app-suspension (docs/node-architecture-2.0.md
 * 2.5). It reads the OS's own list of sleep requests before, during and after
 * the blocker: `powercfg /requests` (needs an administrator) on Windows,
 * `pmset -g assertions` on macOS. Usage: electron probe.cjs
 */
const { app, powerSaveBlocker } = require("electron");
const { execFileSync } = require("node:child_process");
const { setTimeout: sleep } = require("node:timers/promises");

const SETTLE_MS = 2_000;

/** Lists the OS's sleep requests, and tells Electron's from the others. */
const CHECKS = {
  win32: {
    command: ["powercfg", ["/requests"]],
    // Paths are printed as \Device\...\electron.exe.
    isOurs: (list) => /electron\.exe/i.test(list),
  },
  darwin: {
    command: ["pmset", ["-g", "assertions"]],
    isOurs: (list) =>
      list
        .split("\n")
        .some(
          (line) =>
            line.includes(`pid ${process.pid}(`) &&
            /NoIdleSleepAssertion|PreventUserIdleSystemSleep/.test(line),
        ),
  },
};

async function probe() {
  const check = CHECKS[process.platform];
  if (check === undefined) throw new Error(`No check for ${process.platform}`);
  const isListed = (moment) => {
    const list = execFileSync(...check.command, { encoding: "utf8" });
    console.log(`--- ${moment}\n${list}`);
    return check.isOurs(list);
  };

  const before = isListed("before");
  const id = powerSaveBlocker.start("prevent-app-suspension");
  await sleep(SETTLE_MS);
  const during = isListed("during");
  powerSaveBlocker.stop(id);
  await sleep(SETTLE_MS);
  const after = isListed("after");

  if (before || !during || after) {
    throw new Error(`Listed ${JSON.stringify({ before, during, after })}`);
  }
}

app
  .whenReady()
  .then(probe)
  .then(
    () => {
      console.log("OK the OS lists the blocker only while it is on");
      app.exit(0);
    },
    (error) => {
      console.error("FAIL", error);
      app.exit(1);
    },
  );
