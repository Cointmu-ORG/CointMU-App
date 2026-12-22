# Phase 14: Validator lifecycle and guards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One key never runs in two places from this app. Before every Nimbus start the app checks through two gateways that the key is not live elsewhere. It releases held keys only after a clear wait. Exit 129 blocks the key with a red alert. The user can move the key out with its slashing data. The validator state shows in the node card and the tray.

**Architecture:** Main gets a liveness check (`src/main/validatorKeys/livenessCheck.ts`) that reads block data from the selector's beacon gateway pair. The phase 12 start guard (`startGuard.ts`) grows into the key decision for every spawn: hold, keep or release. It runs `slashingdb import` before a release. A run-state poller derives the validator state shown in the renderer and the tray. "Move validator" uses the keymanager delete (phase 12 client) or `slashingdb export`, and writes the keystore, re-encrypted with a password the user chooses, plus the EIP-3076 file. The renderer gets a run-state row, a red alert in the header and a move-out dialog in the `validator-keys` feature.

**Tech Stack:** Electron main (TypeScript, vitest), `@chainsafe/bls-keystore` and `@chainsafe/blst` (pinned in phase 11), the phase 12 keymanager client, React renderer (FSD, steiger), i18next (7 locales). No new dependency.

**Spec:** `docs/node-architecture-2.0.md` sections 2.3 and 3.3 (with 3.1 and 3.4). Issue #204, decisions N10, N11 and N14. Phase 12 minor 8.

## Global Constraints

- Doppelganger detection is never turned off (N10). It is the last line only. The primary guard is the pre-start liveness check through **at least 2 beacon gateways**, never the local node (doc 3.3, guard 3).
- A check that cannot be made holds the key. Nimbus then starts without it. Nothing runs on a guess.
- The keymanager API is called only by main, on 127.0.0.1, with the token file (N11). The renderer sends enum commands, a password for the exported keystore and the dialog texts. It sends no path, URL, route or public key.
- One validator per install (N14).
- Chain-data actions never move, copy or delete `nimbus/validators/`, `nimbus/secrets/`, `hold/` or the slashing database.
- Copy rule (doc 3.3): never say that a validator in the `doppelganger` state signs "nothing", and never present detection as a guarantee.
- User-facing text in all 7 locales (`de en es id ja ru zh`). Indonesian uses "Anda". No internal addresses or host names anywhere. Say "maintainers".
- Tests RED first. Edits only with the Edit/Write tools. Gates as in phase 12: typecheck, `npm test`, oxlint (no new findings over the MainPoS baseline, diffed as normalized `-f unix` lists), steiger, prettier `--check`, `i18n:audit`, build (then `git restore resources/extension.zip`).
- `Closes #204` does not work into `MainPoS`. Close it by hand after the merge.

## Acceptance criteria (#204) and where they land

- **Validator state none → waiting-for-sync → doppelganger → active, plus blocked and moved-out, in the node status and the tray:** Tasks 6 and 8.
- **Key states active-here, blocked, moved-out, exited in the store:** Task 1.
- **Unconfirmed orphan stop or a key live elsewhere → hold/ with the message:** Tasks 2, 3 and 4.
- **Exit 129, doppelganger never off (argument list test):** Task 4. The argument test exists (`nimbusArgs.test.ts`, "never passes --doppelganger-detection").
- **Move validator through the keymanager API with its slashing data; a moved-out key never loads again without a newer slashing file:** Task 7.
- **Chain-data actions never touch the validator folders:** Task 5.
- **Tests and gates:** every task, and Task 9.

## Measured before the plan (devnet 19129, 2026-12-22, read only)

Read through a devnet gateway, no keys, no transactions. At head epoch 2807:

- `POST /eth/v1/beacon/rewards/attestations/2806` answers 404 ("missing state"). Epoch `current - 2` (2805) and older answer.
- In 2805 and 2804, validators 0 and 63 (online) have `source` +302876 and +331270. Validator 56 (offline) has `source` −302525, `target` −561832, `head` 0.
- `POST /eth/v1/validator/liveness/2807` answers `is_live: true` for 0 and `false` for 56.
- The devnet proxy allows every read the check needs: rewards and liveness (POST), proposer duties and every GET.
- The Lighthouse gateway keeps no old states: at head epoch 2808, rewards and proposer duties for 2803 answer 404, while 2806 and 2807 answer. A missed slot's header answers 404. Liveness for `current - 1` answers.
- The Nimbus gateway was far behind (head epoch 1717, `execution_optimistic: true`) and answered 503 for proposer duties and 400 for liveness. With only two devnet gateways, the check cannot pass on the devnet until it catches up, so every key is held there. This is the fail-closed behaviour the doc asks for. The maintainers own that gateway.

So an active validator that attested has `source >= 0`, and one that missed has `source < 0`. A missed head gives 0, not a penalty, so `head` cannot tell them apart. In an inactivity leak a correct source vote earns 0, not more, so the test is `>= 0` and never `> 0`.

## Rulings

Each ruling is a choice this plan makes where the doc leaves one open, with the cost if it is wrong.

- **L1.** Key states in `validator.keyStates`: `active-here`, `held`, `blocked`, `moved-out`, `exited`. `held` means "out of Nimbus's reach until the guard releases it". It replaces phase 12's `imported-held`, and `readKeyState` reads that old value as `held`. A second map, `validator.holdReasons` (pubkey → `imported`, `unchecked`, `orphan`), says why a key is held. _Cost if wrong: low. One store value is renamed on read._
- **L2.** Liveness rule (measured above). Epochs count only where `activation_epoch <= e < exit_epoch`. A key is live when: in a rewards epoch its `source` reward is `>= 0`; or in a proposer-duties epoch it is the proposer of a slot that has a block; or `liveness` says `is_live` for `current - 1` or `current`. _Cost if wrong: high. A false "not live" can run a key twice. The rule never reads `> 0`, and three kinds of evidence must all be clear._
- **L3.** Window, read by the clock epoch `current` (the gateways keep no older states, see above): rewards for `current - 2`, proposer duties for `current - 2` to `current`, liveness for `current - 1` and `current`. Both gateways must answer every read; a failed read means that gateway did not answer. A key is live when either gateway shows it live. _Cost if wrong: low. About 8 reads per gateway, in parallel._
- **L4.** Our own past runs. `validator.lastRunEndMs` (pubkey → ms) is set when a Nimbus of ours that had loaded the key exits or is stopped, when an orphan Nimbus is stopped, and when exit 129 holds the key. Epochs that begin before that time are skipped: their activity may be ours. So a restart after a crash, an app restart or a switch is not "live elsewhere". _Cost if wrong: medium. A duplicate that ran in the same epochs as ours is not seen by this check. Doppelganger detection is the line for that case, as doc 3.3 says._
- **L5.** Release. One check sees one rewards epoch, so clear epochs are collected: `validator.clearEpochs` (pubkey → the last 8 rewards epochs seen clear). A live result empties it. A `held` key is released when the list has `L`, `L - 1` and `L - 2`, where `L` is the rewards epoch of the latest check; each of them begins after `lastRunEndMs` and is at most the lower finalized epoch of the two gateways. Rewards for an epoch are final once its attestation inclusion window (the next epoch) has closed. The key must also pass its no-signing epoch (V11). Release runs `slashingdb import` first when the key came with an EIP-3076 file. Then it moves the keystore back to `nimbus/validators/` and sets `active-here`. An `active-here` key needs no minimum: a clear check keeps it. _Cost if wrong: low. A held key waits at least 3 epochs of checks plus 2 epochs of lag (devnet 6 s slots: about 16 minutes)._
- **L6.** Outcomes for a key that would load. Live → hold, `blocked`, red alert. Fewer than 2 gateways answer → hold, `held` (`unchecked`), released later by L5. Validator status `exited_*` or `withdrawal_*` on both gateways → hold, `exited`, no alert. No validator for the key yet → clear (no deposit yet, nothing can be slashed). _Cost if wrong: medium. Off campus, a node with a database starts without its key until the gateways answer again._
- **L7.** While a key is `held`, main runs the check once per epoch, in light and full mode. When L5 releases the key and full mode runs, main restarts the full node (`restartFullNode`), so the key always loads at a Nimbus start and doppelganger detection applies (doc 3.4). _Cost if wrong: low. geth restarts too, about 1 s._
- **L8.** `blocked` needs the user. The red alert says "This validator is running somewhere else" and offers "I stopped the other one". That sets `held` and keeps `lastRunEndMs`, so the key waits for L5's 3 clear finalized epochs. The alert stays in the header until then. _Cost if wrong: low._
- **L9.** Exit 129: each key is marked `blocked` as soon as it moves (minor 8), and `lastRunEndMs` is the exit time. Unconfirmed orphan stop: the start stays refused (R7), and the key moves to `hold/` as `held` (`orphan`), with `lastRunEndMs` at that time. If the move fails, the start is refused anyway. _Cost if wrong: low._
- **L10.** Run state (UI): `none`, `waiting-for-sync`, `doppelganger`, `active`, `held`, `blocked`, `moved-out`, `exited`. A pure function derives it from the key state, whether full mode runs, whether the keymanager lists the key, Nimbus's `/eth/v1/node/syncing` and the time the key was first seen loaded and synced. `doppelganger` lasts until the start of epoch `epochOf(syncedAt) + 3`, because Nimbus listens for 2 whole epochs (doc 3.3). A poller reads it every 12 s while full mode runs. Main pushes changes on `validator:run-state` and answers `validator:get-run-state`. _Cost if wrong: low. Display only._
- **L11.** Tray: one line "Validator: <state>" when there is a key. `blocked` paints a red dot on the tray icon. The dot is drawn on the icon's bitmap at runtime (no new asset, no image tool). _Cost if wrong: low._
- **L12.** Move out (`validator:move-out`, a password of at least 8 characters, the dialog text). It is refused while a full start runs. Order: if Nimbus lists the key, keymanager `DELETE` (its `slashing_protection` is the export); otherwise `slashingdb export`. Then set `moved-out` and move the keystore to `hold/`, with the export kept as `slashing_protection.json` next to it. Then the user picks a folder, and main writes `keystore-0x<first 8 hex>.json` (re-encrypted with the user's password, scrypt) and `slashing_protection-0x<first 8 hex>.json`, never over an existing file. Running Move out again on a `moved-out` key writes the two files again from `hold/`. _Cost if wrong: medium. The key has left Nimbus before the files are written. If the write fails, the files are still in `hold/` and the retry writes them._
- **L13.** A `moved-out` or `exited` record no longer blocks create or import (N14 counts keys that can run). Importing a public key whose state is `moved-out` needs an EIP-3076 file whose highest signed slot and highest target epoch are at least those of the move-out export; otherwise it is refused with `NEEDS_NEWER_SLASHING`. _Cost if wrong: low._
- **L14.** A key imported without a file (`confirmed-none`) can export once it has run here: the Nimbus database then holds its history since the import. Before that, export and move out are refused with `NO_SLASHING_HISTORY`, as in phase 12. _Cost if wrong: low._
- **L15.** Chain-data guard: `assertOutsideValidatorData(path, nodeRoot)` refuses a path that equals, is inside or contains `nimbus/validators`, `nimbus/secrets` or `hold`. The chain-data move target check, the failed-copy removal and the old-data delete call it. _Cost if wrong: low._

## Review Focus

1. **A crash restart of our own Nimbus** sees our own attestations from a minute ago. Expected: not "live elsewhere" (L4). Test in Task 2.
2. **One gateway answers, the other times out, or answers a malformed reward list.** Expected: the key is held as `unchecked`, Nimbus starts without it. Test in Task 2.
3. **An inactivity leak** (`source` exactly 0 for a correct vote). Expected: live. Test in Task 2.
4. **Move out while full mode starts, or twice in a row.** Expected: refused while starting; the second run writes the files again and deletes nothing. Test in Task 7.
5. **A key that is not yet a validator (deposit pending), or a validator activating after the window.** Expected: clear, not live from the zero rewards before activation. Test in Task 2.

---

### Task 1: Key states, hold reasons and last run

**Files:** `src/bridge/validator-keys.ts`, `src/main/validatorKeys/keyRecord.ts` and its test, `src/main/validatorKeys/keyVault.ts`, `src/main/validatorKeys/importKey.ts` and its test, renderer `STATE_TONES` and locales

**Interface:** `ValidatorKeyState` gets `HELD`, `MOVED_OUT`, `EXITED` (no `IMPORTED_HELD`). `HoldReason = imported | unchecked | orphan`. `readHoldReason(store, pubkey)`, `setHoldReason(store, pubkey, reason | null)`, `readLastRunEndMs(store, pubkey): number` (0 = never), `setLastRunEndMs(store, pubkey, ms)`. `assertNoKey` lets a `moved-out` or `exited` record pass.

- [ ] Tests: the old `imported-held` reads as `held`; unknown still reads as `blocked`; the maps keep other keys; `assertNoKey` refuses for active-here, held and blocked, passes for moved-out and exited; import writes `held` with reason `imported`. RED.
- [ ] Implement. GREEN.

### Task 2: Liveness check

**Files:** `src/main/validatorKeys/livenessCheck.ts` and its test

**Interface:** `checkKeyLiveness(sources: readonly LivenessSource[], subject: LivenessSubject): Promise<LivenessResult>` with `LivenessSubject = { pubkey, currentEpoch, epochStartMs(e), notBeforeMs }` and `LivenessResult = { kind: "no-validator" } | { kind: "exited" } | { kind: "live", by: string } | { kind: "unchecked", reason: string } | { kind: "clear", rewardsEpoch: number | null, finalizedEpoch: number }` (`rewardsEpoch` null when that epoch was skipped). `LivenessSource` wraps one gateway: `id`, `validator(pubkey)`, `finalizedEpoch()`, `sourceReward(epoch, index)`, `proposerSlots(epoch, index)`, `hasBlock(slot)`, `isLive(epoch, index)`.

- [ ] Tests: the measured devnet numbers (`source` +302876 is live; −302525 is not); source 0 is live (leak); proposer with a block is live, without a block is not; `is_live` is live; epochs before `notBeforeMs` and outside activation/exit are skipped; fewer than 2 sources, one read failing, or a malformed answer → unchecked; no validator on both → no-validator; exited on both → exited; the gateways disagree on the validator → unchecked; `finalizedEpoch` is the lower of the two. RED.
- [ ] Implement, plus `gatewayLivenessSource(endpoint)` over `getBeaconData`/`postBeaconData` with the routes the proxy allows. GREEN.

### Task 3: Key decision before every spawn

**Files:** `src/main/validatorKeys/startGuard.ts` and its test, `src/main/validatorKeys/keyFiles.ts` (find, release and move-out folders), `src/main/validatorKeys/slashingImport.ts` and its test, `src/main/node/fullStartupWiring.ts`

**Interface:** `decideKey(input): KeyDecision` (pure: keep, hold with state and reason, release, nothing) and `guardKeys(deps: KeyGuardDeps): Promise<KeyGuardOutcome>` replacing `holdForeignKeys`. `KeyGuardOutcome = { loadable: pubkey | null, released: boolean }`. `spawnWithKey` calls it and loads only `loadable`.

- [ ] Tests: active-here + clear → keeps; live → blocked + held folder; unchecked → held (`unchecked`); exited → exited; `nextClearEpochs` adds, keeps 8 and empties on live; held + clear epochs L, L−1, L−2 → `slashingdb import` (file keys only) then release; held with a gap or only 2 → stays; held before its no-signing epoch → stays; an imported active key loads; a failed import or move leaves the key held and throws. RED.
- [ ] Implement. GREEN.

### Task 4: Exit 129, orphans, last run, release timer

**Files:** `src/main/nimbus/nimbusExit.ts`, `src/main/nimbus/nimbusSupervision.ts` and their tests, `src/main/node/fullStartup.ts` and its test, `src/main/node/fullStartupWiring.ts`, `src/main/node/validatorRelease.ts` and its test

- [ ] Tests: `moveValidatorKeysToHold` calls `onMoved` per key, so a failure on the second leaves the first `blocked` (minor 8); exit 129 sets `lastRunEndMs`; a stop or exit after the key loaded sets `lastRunEndMs`; an orphan stop failure holds the keys as `orphan` and still refuses; the held-key watcher checks once per epoch, restarts full mode only when it released the key and full mode runs, and stops when no key is held. RED.
- [ ] Implement. GREEN.

### Task 5: Chain-data guard

**Files:** `src/main/node/validatorDataGuard.ts` and its test, `src/main/geth/process/chainDataMove.ts`, `src/main/geth/process/chainDataCopy.ts`

- [ ] Tests: a path equal to, inside or above `nimbus/validators`, `nimbus/secrets` or `hold` is refused; `deleteOldChainData` and the move target refuse such a root; a sibling folder passes. RED.
- [ ] Implement. GREEN.

### Task 6: Run state, IPC and tray

**Files:** `src/main/validatorKeys/runState.ts` and its test, `src/main/validatorKeys/runStateWatch.ts`, `src/main/ipc/validatorKeysIpc.ts` and its test, `src/bridge/ipc-channels.ts`, `src/preload/index.ts`, `src/main/app/tray.ts` and its test, `src/main/app/trayBadge.ts` and its test, `src/main/app/shellText.ts`, shell locales

- [ ] Tests: each L10 transition; doppelganger ends at `epochOf(syncedAt) + 3`; the tray line per state; the badge paints red pixels only in its corner; `get-run-state` takes no argument. RED.
- [ ] Implement. GREEN.

### Task 7: Move out and re-import

**Files:** `src/main/validatorKeys/moveOut.ts` and its test, `src/main/validatorKeys/slashingInterchange.ts` (highest slot and epoch) and its test, `src/main/validatorKeys/slashingExport.ts` (L14), `src/main/validatorKeys/importKey.ts` (L13), `src/main/ipc/validatorKeysIpc.ts`

- [ ] Tests: the L12 order (delete, state, hold, files); keymanager status `deleted` or `not_active` passes, `error` refuses with no state change; no Nimbus → `slashingdb export`; a second run re-exports from `hold/`; refused while starting; a short password refused; files never overwritten; re-import of a moved-out key with an older or no file → `NEEDS_NEWER_SLASHING`, with a newer one → `held`. RED.
- [ ] Implement. GREEN.

### Task 8: Renderer

**Files:** `src/renderer/src/features/validator-keys/` (run-state hook and row, blocked alert, move-out dialog, card), `src/renderer/src/pages/dashboard/ui/node-sync-card.component.tsx`, `src/renderer/src/widgets/layout/ui/app-header.component.tsx`, 7 locales

- [ ] Tests: the row shows each state with the copy rule; the alert shows only for `blocked` and calls recheck; the move-out dialog needs a password of 8 or more and its confirmation; main's codes show. RED.
- [ ] Implement. GREEN.

### Task 9: Gates, docs and PR

- [ ] typecheck, tests, lint (diff against the MainPoS baseline), steiger, prettier, i18n audit, build.
- [ ] Update doc 3.3 (the measured reward rule replaces UNVERIFIED) and 2.3. Open the PR into `MainPoS`.
