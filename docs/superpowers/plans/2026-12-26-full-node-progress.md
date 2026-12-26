# Full Node Progress Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings → Network → Node mode shows what a starting full node is doing, how far it is, and whether it has stopped making progress.

**Architecture:** Main keeps one small in-memory progress state. Three existing places feed it: the start steps (through a wrapper), the download loop (through a callback) and the 12 s local node check. The settings row reads that state over one new IPC channel while it is on screen.

**Tech Stack:** Electron main (TypeScript, vitest), React renderer (FSD, steiger), i18next (7 locales). No new dependency.

**Spec:** Issue #260. Related: #258.

## Global Constraints

- How the node and the validator are started, stopped, restarted and synced does not change. The progress code only observes: it never throws into, delays or decides anything in those paths.
- Whether the local node serves reads is still decided by `isLocalNodeCaughtUp` and `checkLocalNode`, unchanged.
- User-facing text in all 7 locales (`de en es id ja ru zh`), with each locale's own plural forms. Indonesian uses "Anda".
- No internal addresses, host names or personal names in code, tests, the issue or the PR.
- Tests RED first. Edits only with the Edit/Write tools: no heredoc, `sed -i`, `prettier --write` or `eslint --fix`.
- PR into `MainPoS`, not merged. It waits until the 48 h soak is finished. Close #260 by hand after the merge.

## What the code does today

- `syncPercentOf` (`nodeStatus.ts`): pure. Reused for geth's percent.
- `readNodeStatus` (same file): **not usable here** (#261). It goes through `callGethRpc`, which asks the selected CointMU server until the local node has caught up. It would show the server's sync, not the user's.
- `head.syncDistance` in the staking view: same. The field and its meaning are reused, not that read.
- `localNodeWatch.ts`: the right source. Every 12 s it asks the local geth `eth_syncing` and the local Nimbus `/eth/v1/node/syncing`, but keeps only two flags and the head slot.
- `archiveDownload.ts`: counts the bytes of each chunk, but reports them to nobody.
- `fullStartup.ts`: runs the steps in a fixed order and reports only a failure.
- `node-mode-setting.component.tsx`: clears the "starting" note only when full mode ends, never when the node is ready.

Checked in the source of the pinned clients:

- geth 1.17.11 answers `eth_syncing: false` both when it is synced and when it has not started, because Nimbus has not given it a target yet. `false` alone is not "synced".
- Nimbus 26.11.2 reports `sync_distance` 0 for a small lag, and `is_syncing` is just `sync_distance > 0`. `is_optimistic` is true while geth has not verified the head block.

## Rulings

Each ruling is a choice this plan makes where the issue leaves one open, with the cost if it is wrong.

- **P1.** geth sync and Nimbus sync show together as two lines, not one after the other. They run in parallel, and geth cannot sync before Nimbus gives it a target. _Cost if wrong: low._
- **P2.** geth's percent is `syncPercentOf` (current / highest block). Nimbus's percent is the share of the largest gap seen in this run that is already closed. Head / target, as in the staking view, would read about 99.9% from the first second, because Nimbus starts from a recent checkpoint. The percent starts again at 0 after an app restart, so the line always shows the slots behind next to it (maintainers, 2026-12-26). _Cost if wrong: low._
- **P3.** "Slots behind" is the larger of `sync_distance` and the lag behind the CointMU servers. The second one is already read by the same check. _Cost if wrong: low._
- **P4.** "Ready" needs `isLocalNodeCaughtUp` and a head that geth has verified (`is_optimistic` false). This affects the text only. _Cost if wrong: low, "ready" shows up to one check later than reads move._
- **P5.** Any progress resets the timer, so a slow but moving download or sync never shows the notice (maintainers, 2026-12-26). "No progress" means:
  - Download, geth start, Nimbus start: 60 s without a change. The downloader gives up on a silent connection after 30 s and tries again, so one retry does not trigger it.
  - Sync: 5 minutes (the existing `STALL_WINDOW_MS`), counted per client and only while that client is behind. For geth, any `eth_syncing` field except `highestBlock` counts as progress, because during the state download the block number stands still. For Nimbus, only a higher head slot counts.
  - _Cost if wrong: low, a notice too early or too late._
- **P6.** A stalled Nimbus with fewer than 3 peers also gets the hint from #258. The app only says so. The resync button from #258 is not part of this. _Cost if wrong: low._
- **P7.** Two reads are added to the existing 12 s check, both local: geth `net_peerCount` and Nimbus `/eth/v1/node/peer_count`. No new timer talks to the node. A failed peer read shows no peer count and does not affect the caught-up decision. _Cost if wrong: low._
- **P8.** The row asks main every 2 s (the dashboard's interval) while it is on screen in full mode. This reads memory only. _Cost if wrong: low._
- **P9.** It shows only in Settings → Network. The dashboard stays as it is. _Cost if wrong: low, can be added later on the same channel._
- **P10.** The existing "starting" note stays for the moment between the click and the first progress answer, then the progress replaces it. No existing test changes. _Cost if wrong: low._

## Known limits

- With Settings → Advanced → HTTP RPC off, the existing check cannot read geth. The geth line then says that its status can't be read, and the node never counts as ready. The reads already behave that way today.
- geth's percent can stay near 100% while it downloads the state or builds indexes. The stall rule in P5 covers this.
- Checking and unpacking a finished download shows as 100% of that download.

## File Structure

New:

- `src/bridge/node-progress.ts`: types shared by main and renderer
- `src/main/node/nodeSyncView.ts`: pure, turns local answers into the two sync lines
- `src/main/node/fullNodeProgress.ts`: the progress state and the stall clock
- `src/main/node/fullStartProgress.ts`: wrapper that notes each start step
- `src/renderer/src/widgets/settings-panels/ui/full-node-progress.component.tsx`: polling hook and the progress block

Changed:

- `src/main/node/localNodeWatch.ts`: hands its answers to the progress state
- `src/main/node/fullStartupWiring.ts`, `nodeModeWiring.ts`: use the wrapper, pass the download callback, clear on light mode
- `src/main/nodeBinaries/archiveDownload.ts`, `nodeBinaries.ts`: optional `onProgress` callback
- `src/bridge/ipc-channels.ts`, `src/main/ipc/nodeIpc.ts`, `src/preload/index.ts`, `index.d.ts`: one read channel
- `src/renderer/src/shared/api/node-mode.service.ts`: `getFullNodeProgress`
- `src/renderer/src/widgets/settings-panels/ui/node-mode-setting.component.tsx`: shows the block, hides the note
- `src/renderer/src/locales/*/settings.json`: texts

## Review Focus

1. **The local node is behind while a CointMU server is in sync.** Expected: the local numbers show. Test in Task 3.
2. **A peer read fails or is slow.** Expected: sync numbers without peers, and the local node is still accepted at the same moment as today. Test in Task 3.
3. **A settings restart in full mode while the 12 s check keeps running.** Expected: "Starting geth", not old sync numbers. Test in Task 1.
4. **A resumed download.** Expected: it starts at the kept percent, and goes back to 0 if the server ignores the resume. Test in Task 2.
5. **The user goes back to light during a download.** Expected: the progress disappears, and late chunks do not bring it back. Test in Task 4.

---

### Task 1: Progress state in main

**Files:**

- Create: `src/bridge/node-progress.ts`, `src/main/node/nodeSyncView.ts`, `src/main/node/fullNodeProgress.ts`
- Test: `src/main/node/nodeSyncView.test.ts`, `src/main/node/fullNodeProgress.test.ts`

**Interfaces:**

- Consumes: `syncPercentOf`, `parseNodeSyncing`, `isLocalNodeCaughtUp`, `STALL_WINDOW_MS`
- Produces, in `src/bridge/node-progress.ts`:

```ts
export const ClientSyncState = {
  UNREADABLE: "unreadable",
  WAITING: "waiting",
  SYNCING: "syncing",
  SYNCED: "synced",
} as const;
export interface DownloadProgress {
  readonly client: "geth" | "nimbus";
  readonly receivedBytes: number;
  readonly totalBytes: number;
}
export interface GethSync {
  readonly state: ClientSyncState;
  readonly percent: number | null;
  readonly currentBlock: number | null;
  readonly targetBlock: number | null;
  readonly peers: number | null;
  readonly isStalled: boolean;
}
export interface NimbusSync {
  readonly state: ClientSyncState;
  readonly percent: number | null;
  readonly slotsBehind: number | null;
  readonly peers: number | null;
  readonly isStalled: boolean;
}
export type FullNodeProgress =
  | { readonly step: "preparing" }
  | {
      readonly step: "downloading";
      readonly download: DownloadProgress;
      readonly isStalled: boolean;
    }
  | {
      readonly step: "starting-geth" | "starting-nimbus";
      readonly isStalled: boolean;
    }
  /** sync is null until the first check after the start. */
  | { readonly step: "syncing"; readonly sync: NodeSync | null }
  | { readonly step: "ready" };
export interface NodeSync {
  readonly geth: GethSync;
  readonly nimbus: NimbusSync;
}
```

- Produces, in main:

```ts
/** Raw answers of one local check; null when that read failed. */
export interface LocalNodeSample {
  readonly gethSyncing: unknown | null;
  readonly gethPeers: number | null;
  readonly nimbusSyncing: unknown | null;
  readonly nimbusPeers: number | null;
  readonly gatewayHeadSlot: number | null;
}
export function createFullNodeProgress(now: () => number): {
  enter(step: StartStep): void;
  download(progress: DownloadProgress): void;
  sample(sample: LocalNodeSample): void;
  clear(): void;
  read(): FullNodeProgress | null;
};
export const fullNodeProgress = createFullNodeProgress(Date.now);
```

`StartStep` is `"preparing" | "starting-geth" | "starting-nimbus" | "syncing"`. `sample` is ignored unless the step is `syncing` or `ready`. `download` is ignored after `clear` until the next `enter`.

- [ ] **Step 1: Write the failing tests.** `nodeSyncView.test.ts`:
  - `currentBlock 0x32, highestBlock 0x64` gives `syncing`, percent 50, blocks 50 / 100
  - `eth_syncing: false` with an optimistic Nimbus head gives geth `waiting`; with a verified head, `synced`
  - `sync_distance "40"` and a server head 60 slots ahead gives `slotsBehind: 60`; with no server, 40
  - a gap of 100 that shrinks to 25 gives percent 75; a gap that grows to a new maximum gives 0
  - a failed or malformed answer gives `unreadable` for that client only
- [ ] **Step 2: Write the failing tests.** `fullNodeProgress.test.ts`, with a fake clock:
  - steps read back in the order they were entered; `clear` gives `null`
  - download: not stalled at 59 s without new bytes, stalled at 60 s, cleared by the next byte
  - slow but moving: one chunk every 59 s, or one block or slot every 299 s, never stalls
  - Nimbus: same head slot stalls at 300 s, also when `slotsBehind` grows; a higher head slot clears it
  - geth: same `currentBlock` but more `syncedAccounts` does not stall; only a higher `highestBlock` does stall
  - a client that is `waiting`, `synced` or `unreadable` never stalls
  - caught up but optimistic stays `syncing`; caught up and verified is `ready`; falling behind later is `syncing` again
  - a sample during `starting-geth` is ignored (Review Focus 3)
- [ ] **Step 3:** Run `npx vitest run src/main/node/nodeSyncView.test.ts src/main/node/fullNodeProgress.test.ts`. Expected: FAIL. Start from stubs, so the failures are assertion errors.
- [ ] **Step 4:** Implement the three files. `is_optimistic` and `sync_distance` get their own lenient parser in `nodeSyncView.ts`; `parseNodeSyncing` stays as it is, because it also checks the servers' answers.
- [ ] **Step 5:** Run the same command. Expected: PASS.
- [ ] **Step 6:** Commit `feat(node): track full node start and sync progress`.

### Task 2: Download progress

**Files:**

- Modify: `src/main/nodeBinaries/archiveDownload.ts`, `src/main/nodeBinaries/nodeBinaries.ts`
- Test: `archiveDownload.test.ts`, `nodeBinaries.test.ts`

**Interfaces:**

- Produces: optional `onProgress?: (receivedBytes: number, totalBytes: number) => void` on `DownloadOptions` and `EnsureDeps`. It is called once when a request's body starts, with the kept bytes, and after each written chunk.

- [ ] **Step 1: Write the failing tests:**
  - a full download ends with `(archiveBytes, archiveBytes)`, and the values never fall
  - a resumed download first reports the kept bytes; a server that ignores `Range` first reports 0 (Review Focus 4)
  - `ensureNodeBinary` passes the callback on, and does not call it for an installed binary
- [ ] **Step 2:** Run `npx vitest run src/main/nodeBinaries`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. `writeBody`'s `onChunk` gets the written byte count. The stall timer, retries and checks stay as they are.
- [ ] **Step 4:** Run the same command. Expected: PASS, including the memory test.
- [ ] **Step 5:** Commit `feat(node): report node binary download progress`.

### Task 3: Feed the state from the start and the local check

**Files:**

- Create: `src/main/node/fullStartProgress.ts`
- Modify: `src/main/node/fullStartupWiring.ts`, `src/main/node/nodeModeWiring.ts`, `src/main/node/localNodeWatch.ts`
- Test: `src/main/node/fullStartProgress.test.ts`, `src/main/node/localNodeWatch.test.ts` (new)

**Interfaces:**

- Consumes: `fullNodeProgress` and `LocalNodeSample` (Task 1), `onProgress` (Task 2)
- Produces: `withProgress(deps: FullStartupDeps, progress: Pick<typeof fullNodeProgress, "enter" | "clear">): FullStartupDeps`; optional `onDownload?: (progress: DownloadProgress) => void` on `FullStartOptions`

The wrapped steps:

- `stopOrphans`: `preparing`
- `spawnGeth`: `starting-geth`
- `startNimbus`: `starting-nimbus`
- `onNimbusStarted`: `syncing`
- `block`: `clear`

The wrapper goes around the deps in `startFullAtLaunch` and `startFullStack` only. `checkFullModeAvailability` builds the same deps just to check them, so Settings must not reset a running start's progress.

- [ ] **Step 1: Write the failing tests.** `fullStartProgress.test.ts`:
  - a successful `fullStartupSteps` run gives the steps in the table's order, and the calls and results of the wrapped deps are the same as without the wrapper
  - a block clears the progress and still reaches the original `block` with its reason and fork
- [ ] **Step 2: Write the failing tests.** `localNodeWatch.test.ts`, with a fake selector and `fetch`:
  - the sample holds the local answers while the server reports a synced head (Review Focus 1)
  - a failed or hanging peer read still calls `setLocalEndpoint` with the local node, without waiting for the peer read (Review Focus 2)
  - geth down and Nimbus up: Nimbus's answer is in the sample, and the local node is taken out as today
  - each tick sends `eth_syncing` and the local `/eth/v1/node/syncing` once
- [ ] **Step 3:** Run `npx vitest run src/main/node`. Expected: the new tests FAIL.
- [ ] **Step 4:** Implement. `tick` starts the reads once and gives the same promises to `checkLocalNode` and, through `Promise.allSettled` with the peer reads, to `fullNodeProgress.sample`.
- [ ] **Step 5:** Run the same command. Expected: PASS, with `fullStartup.test.ts` and `nodeModeSwitch.test.ts` untouched.
- [ ] **Step 6:** Commit `feat(node): feed progress from the start steps and the local check`.

### Task 4: IPC channel

**Files:**

- Modify: `src/bridge/ipc-channels.ts`, `src/main/ipc/nodeIpc.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, `src/renderer/src/shared/api/node-mode.service.ts`, `src/renderer/src/shared/api/index.ts`
- Test: `src/main/ipc/nodeIpc.test.ts`

**Interfaces:**

- Produces: `NODE_CHANNELS.GET_FULL_PROGRESS = "node:get-full-progress"`, `window.api.node.getFullNodeProgress(): Promise<FullNodeProgress | null>`, and `getFullNodeProgress()` in `@/shared/api`

- [ ] **Step 1: Write the failing tests:** the handler returns the current progress in full mode, and `null` in light mode even when a late download chunk arrived (Review Focus 5).
- [ ] **Step 2:** Run `npx vitest run src/main/ipc/nodeIpc.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. The handler checks `getNodeMode()` first.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(node): expose full node progress to the renderer`.

### Task 5: Settings row and texts

**Files:**

- Create: `src/renderer/src/widgets/settings-panels/ui/full-node-progress.component.tsx`
- Modify: `node-mode-setting.component.tsx`, `src/renderer/src/locales/{de,en,es,id,ja,ru,zh}/settings.json`
- Test: `full-node-progress.component.test.tsx` (new), `node-mode-setting.component.test.tsx` (new cases only)

**Interfaces:**

- Consumes: `getFullNodeProgress` (Task 4)
- Produces: `useFullNodeProgress(isFull: boolean): FullNodeProgress | null` and `FullNodeProgressBlock({ progress })`

English texts under `settings:networkSettings.nodeMode.progress`:

- `preparing`: Preparing the full node…
- `downloading`: Downloading {{client}}: {{percent}}% ({{received}} of {{total}} MB)
- `startingGeth`: Starting geth…
- `startingNimbus`: Starting Nimbus…
- `checking`: Checking how far your node is…
- `syncing`: Syncing your node
- `gethSyncing`: geth: {{percent}}%, block {{current}} of {{target}}
- `gethWaiting`: geth: getting ready to sync
- `nimbusSyncing_one` / `_other`: Nimbus: {{percent}}%, {{slots}} slot behind / {{slots}} slots behind
- `synced`: {{client}}: up to date
- `unreadable`: {{client}}: status can't be read
- `peers_one` / `_other`: {{count}} peer / {{count}} peers
- `readsOnServers`: Reads stay on the CointMU servers until your node has caught up.
- `ready`: Your full node is up to date.
- `stalledDownload`: No data has arrived for a while. Check your internet connection.
- `stalledStart`: This is taking longer than usual.
- `stalledSync`: {{client}} has made no progress for more than 5 minutes.
- `stalledFewPeers`: With fewer than 3 peers, Nimbus can get stuck where the chain has a long gap without blocks.

- [ ] **Step 1: Write the failing tests.** `full-node-progress.component.test.tsx`:
  - each step shows its text; downloading and syncing show a `progressbar` with `aria-valuenow`
  - geth and Nimbus show together, each with its peers; an unknown peer count is left out
  - a stalled Nimbus shows `stalledSync`, with `stalledFewPeers` at 2 peers and without it at 3 or unknown
  - the hook does not ask in light mode, asks every 2 s in full mode, and stops on unmount
  - a failed read keeps the last progress
- [ ] **Step 2: Add the failing cases** to `node-mode-setting.component.test.tsx`: the "starting" note goes away once progress arrives and stays away at `ready`; an app started in full mode shows the progress without a click.
- [ ] **Step 3:** Run `npx vitest run src/renderer/src/widgets/settings-panels`. Expected: the new tests FAIL.
- [ ] **Step 4:** Implement. The block goes below the `SettingRow`. Only the step name and the stall notice are in a live region (`role="status"`), so a screen reader does not read every percent. Numbers use `Intl.NumberFormat` with the app language.
- [ ] **Step 5:** Add the texts to all 7 locales. Then run the same command and `npm run i18n:audit`. Expected: PASS, no missing key.
- [ ] **Step 6:** Commit `feat(settings): show full node progress in the node mode setting`.

### Task 6: Checks and PR

- [ ] **Step 1:** Run `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run i18n:audit`, `npm test` and `npm run build`. Expected: all pass.
- [ ] **Step 2:** Check that the diff of `fullStartup.ts`, `nodeModeSwitch.ts`, `fullStop.ts`, `nimbusSupervision.ts` and `localNodeSource.ts` is empty.
- [ ] **Step 3:** Push with `git push -u origin feat/full-node-progress` and open the PR into `MainPoS`. State in it: do not merge before the 48 h soak is finished, which parts were not tested on a real node, and that the non-English texts need a native check.

A run against a real node (download, sync, ready) needs a machine with devnet access, so it is not part of this plan. It should happen after the soak and before the merge.
