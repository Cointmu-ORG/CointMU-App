# Phase 15: Keeping the validator online Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While a validator runs, the app stays in the tray, blocks idle sleep, tells the user how long a sleep kept the validator offline, and asks before a quit stops it. It can start at login on Linux too, and a new validator key offers that.

**Architecture:** The phase 14 run-state poll drives everything. Its broadcast feeds the tray (`traySetup.ts`) and a small power module (`validatorPower.ts`). The quit question reads the key state and the node directly, so it never waits for a poll. Linux login start is one file, written by `xdgAutostart.ts` behind the existing `loginItem.ts`.

**Tech Stack:** Electron main (`powerSaveBlocker`, `powerMonitor`, `Tray`), vitest, React renderer (FSD, steiger), i18next (7 locales). No new dependency.

**Spec:** `docs/node-architecture-2.0.md` sections 2.5 and 3.7. Issue #205, decision N16. Blocked by #204 (phase 14, PR #248): this branch is stacked on it.

## Global Constraints

- User-facing text in all 7 locales (`de en es id ja ru zh`). Indonesian uses "Anda". No internal addresses or host names. Say "maintainers".
- No guard reads the run state (phase 14 L10 keeps it display-only). Tray, power blocker and texts may.
- An ending OS session and an updater install are never questioned (`appQuit.ts`).
- Tests RED first. Edits only with the Edit/Write tools. Gates as in phase 14.
- `Closes #205` does not work into `MainPoS`. Close it by hand after the merge.

## Rulings

- **O1.** "While a validator is active" means the key is loaded or about to load here: run state `waiting-for-sync`, `doppelganger` or `active` (`isValidatorRunning`). A held, blocked, moved-out or exited key does not count: quitting stops no duties then. _Cost if wrong: low._
- **O2.** While the validator runs, the tray shows whatever Settings says about the close button, so closing hides the window. The tray is never removed while the window is hidden: a crash or a stop of the validator would otherwise leave a running app with no way back to its window. It goes when the window shows again. _Cost if wrong: low._
- **O3.** Devnet sessions get the tray too. Validators exist only on the devnet until the mainnet profile pins its chain parameters, so the old exception would hide this phase from every test. _Cost if wrong: low. The close button's default stays Quit._
- **O4.** macOS keeps the dock convention (closing the window leaves the app and the validator running) and has no tray. A Linux desktop without a tray host cannot hide; closing there quits, with the question of O6. _Cost if wrong: low._
- **O5.** The tray icon carries a dot: green for active, amber for waiting, doppelganger and held, red for blocked. The tooltip and the menu say the same in words. _Cost if wrong: low._
- **O6.** The quit question for a running validator is always asked. It ignores "Ask before quitting" and has no "Don't ask again" (doc 1.5, A12). It reads the key state and the node at that moment, not the last poll. _Cost if wrong: low. One more click._
- **O7.** Linux autostart is `$XDG_CONFIG_HOME/autostart/cointmu.desktop` (default `~/.config`), for packaged builds. `Exec` is the AppImage file (`APPIMAGE`), else the executable. An enabled entry is rewritten at each start, and when an update renames the AppImage (`appimage-filename-updated`): the release file name holds the version, so the old path is gone after an update. An entry the user disabled (`Hidden=true` or `X-GNOME-Autostart-enabled=false`) counts as off and is left alone. _Cost if wrong: medium. A stale path means the validator stays off after a reboot._
- **O8.** The offer to start at login sits on the validator key card while the key is `active-here` or `held` and start at login is off. It is a notice with a button, not a dialog. _Cost if wrong: low._
- **O9.** Sleep report: main records the time at `suspend` and adds the length at `resume`, if the validator ran when the suspend began. Under 1 minute is not reported. The renderer takes the sum once and puts it in the notifications (history, desktop, toast), so the user's notification settings apply. A closed window (macOS) takes it when it opens again. _Cost if wrong: low._
- **O10.** The update prompts say that the validator waits about 2 epochs after the restart, only while the validator runs. _Cost if wrong: low._

## Measured before the plan (2026-12-22)

Electron on a Linux desktop with neither GNOME's session manager nor `org.freedesktop.PowerManagement` (Hyprland): `powerSaveBlocker.start('prevent-app-suspension')` reports `isStarted() === true`, but makes no D-Bus call and `systemd-inhibit --list` shows no idle or sleep block. So the blocker is best effort on Linux. The `suspend` event does work there: Electron holds a logind `sleep` delay lock. Windows and macOS are checked in CI (Task 6).

## Review Focus

1. **Nimbus crashes while the window is hidden.** Expected: the tray stays (O2). Test in Task 2.
2. **`resume` without `suspend`, or two `suspend` events** (Windows sends more than one resume). Expected: one report, measured from the first suspend. Test in Task 3.
3. **An AppImage path with spaces, quotes, `$`, `%` or a backslash.** Expected: a valid `Exec`. Test in Task 4.
4. **The user ticked "Don't ask again" earlier.** Expected: the validator question still comes. Test in Task 1.
5. **Writing the autostart file fails.** Expected: the setting returns to what the system will do, and the offer says so. Test in Tasks 4 and 5.

---

### Task 1: Running rule and quit question

**Files:** `src/bridge/validator-keys.ts`, `src/main/app/quitConfirmation.ts` and its test, `src/main/app/validatorRunState.ts`, `src/main/app/shellText.ts`, `src/bridge/types.ts`

- [ ] Tests: asks with the validator question while it runs, also with the setting off; never calls `disable`; falls back to the busy question otherwise. RED.
- [ ] Implement. GREEN.

### Task 2: Tray

**Files:** `src/main/app/traySetup.ts` and its test, `src/main/app/tray.ts`, `src/main/app/trayIcon.ts`, `src/main/app/trayBadge.ts` and its test, `src/main/app/index.ts`

- [ ] Tests: wanted by the setting, by a running validator, and while the window is hidden; the dot per state. RED.
- [ ] Implement. GREEN.

### Task 3: Power

**Files:** `src/main/app/validatorPower.ts` and its test, `src/main/app/validatorRunState.ts`, `src/main/ipc/validatorRunStateIpc.ts`, `src/bridge/ipc-channels.ts`, `src/preload/index.ts`

- [ ] Tests: one blocker while running, stopped after; the report's length, sum, minimum and single take; Review Focus 2. RED.
- [ ] Implement. GREEN.

### Task 4: Linux autostart

**Files:** `src/main/app/xdgAutostart.ts` and its test, `src/main/app/loginItem.ts` and its test, `src/main/app/updater.ts` and its test, `src/main/ipc/shellIpc.ts`

- [ ] Tests: entry content and quoting, disabled entries, `XDG_CONFIG_HOME`, refresh at start, renamed AppImage, failed write. RED.
- [ ] Implement. GREEN. Check an entry with `desktop-file-validate`.

### Task 5: Renderer

**Files:** `src/renderer/src/features/validator-keys/` (offer, update note, sleep report hook), the update banners, About, General settings, `App.tsx`, 7 locales

- [ ] Tests: the offer shows only when supported and off, and says when it failed; the note shows only while running; the sleep report is dispatched with hours or minutes. RED.
- [ ] Implement. GREEN.

### Task 6: Platform check, docs, gates and PR

- [ ] `scripts/power-check/probe.cjs` and `.github/workflows/power-check.yml`: on Windows and macOS runners, `powercfg /requests` and `pmset -g assertions` list the blocker.
- [ ] Update doc 2.5 and 3.7. typecheck, tests, lint, steiger, prettier, i18n audit, build. Open the PR into `MainPoS`.
