# Phase 17: Update notices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A user whose node would stop following the chain at a scheduled fork sees it early, with a countdown. The maintainers can also call for an update through the signed feed.

**Architecture:** A new main module `src/main/updateNotice/` combines two sources: the fork check of phase 10 (moved out of the start wiring, so both use it) and a new item type of the signed feed. It pushes the notices that apply to every window. The renderer feature `update-notice` shows them as a banner and one desktop notification.

**Tech Stack:** Electron main (TypeScript, vitest), React renderer (FSD, steiger), i18next (7 locales). No new dependency.

**Spec:** `docs/node-architecture-2.0.md` section 6. Issue #207, decision N15.

## Global Constraints

- The app never stops a node or a validator because of a notice.
- The notice cannot be dismissed. Its button opens only the fixed release page, never a URL from the feed.
- User-facing text in all 7 locales (`de en es id ja ru zh`). Indonesian uses "Anda". No internal addresses or host names anywhere. Say "maintainers".
- Tests RED first. Edits only with the Edit/Write tools. Gates as in phase 16.
- `Closes #207` does not work into `MainPoS`. Close it by hand after the merge.

## Feed item (for the CointMU-Bot publisher PR)

One element of the payload's `items`, beside the announcements of CointMU-Bot#22:

```json
{
  "id": "2026-12-23-heze",
  "type": "mandatory-update",
  "minAppVersion": "2.1.0",
  "profile": "mainnet",
  "deadline": "2027-03-01T00:00:00+07:00"
}
```

- `minAppVersion`: X.Y.Z. Apps below it show the notice.
- `profile`: `mainnet` or `devnet`, the app's network profile ID.
- `deadline`: ISO 8601 with a time zone.
- The item lives as long as it is in the feed. Released apps drop an item whose type they do not know and keep the rest of the feed.

## Rulings

Each ruling is a choice this plan makes where the doc leaves one open, with the cost if it is wrong.

- **U1.** The fork notice shows only in full mode; a validator always runs in full mode. Light mode keeps working past the fork. _Cost if wrong: low._
- **U2.** The mandatory-update notice shows in both modes: the item has no mode, and the maintainers chose to call it mandatory. _Cost if wrong: low, a light-mode user sees a notice they could ignore._
- **U3.** The local Nimbus is not asked for its fork schedule: it runs the same pinned `config.yaml` the check already reads, so its answer adds nothing. _Cost if wrong: low._
- **U4.** A fork that only a gateway named stays shown until a gateway answers without it. Losing the gateways must not hide the notice. _Cost if wrong: low._
- **U5.** The check runs at start and every 5 minutes; a mode change applies at once. _Cost if wrong: low._
- **U6.** The notification goes through the app's own notifications, once per app run and notice, so it follows the user's notification settings. The banner does not depend on them. _Cost if wrong: low._
- **U7.** After the fork or the deadline the notice stays, with text that says it has passed. _Cost if wrong: low._
- **U8.** With several matching feed items, the one with the earliest deadline shows. _Cost if wrong: low._

## Known limits

- The feed is reachable only on campus, and the last good feed is kept in memory only (doc 6, Risks).
- A prerelease app version is not X.Y.Z, so it never matches `minAppVersion`, like `minVersion` today.

## Review Focus

1. **The gateways go away after one named a fork.** Expected: the notice stays. Test in Task 2.
2. **The feed item carries a link.** Expected: ignored, the button opens the fixed page. Tests in Tasks 1 and 2.
3. **The item is for the other profile, or this app is new enough.** Expected: no notice. Test in Task 1.
4. **The fork check throws.** Expected: the last notice stays and nothing stops. Test in Task 2.

---

### Task 1: The feed item

**Files:** `src/bridge/update-notice.ts`, `src/main/announcements/mandatoryUpdate.ts` and its test, `announcementFeed.ts`, `announcementService.ts` and its test

- [ ] Tests: a good item; each malformed field drops the item only; other profile; new enough; earliest deadline; read from a signed feed and not listed as an announcement. RED.
- [ ] Implement. GREEN.

### Task 2: The notices in main

**Files:** `src/main/node/forkCheck.ts` (moved from `fullStartupWiring.ts`), `src/main/updateNotice/updateNotices.ts` and its test, `appUpdateNotices.ts`, `src/main/ipc/updateNoticeIpc.ts` and its test, `announcementIpc.ts`, `src/main/app/index.ts`, `macUpdateNotice.ts`, `src/bridge/ipc-channels.ts`, `src/preload/`

- [ ] Tests: the review focus cases; full and light mode; a change is pushed once. RED.
- [ ] Implement. GREEN.

### Task 3: Banner and notification

**Files:** `src/renderer/src/features/update-notice/`, `src/renderer/src/app/App.tsx`, 7 locales

- [ ] Tests: the text before, after and without a known time; the countdown unit; no dismiss button; the button; one notification per notice. RED.
- [ ] Implement. GREEN.

### Task 4: Gates, docs and PR

- [ ] typecheck, tests, lint (diff against the MainPoS baseline), steiger, prettier, i18n audit, build.
- [ ] Update doc 6. Open the PR into `MainPoS`.
