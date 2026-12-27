# Local Node State Implementation Plan (#261, #262)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In full mode, the dashboard card, the tray, the quit question and the stall watchdog follow the local node, also before it has caught up, and the app sees and uses a caught-up local node when HTTP RPC is off.

**Architecture:** The app reaches its own geth over the private IPC endpoint, which stays on whatever the HTTP setting says. The existing 12 s check of the local node stays the only reader of the sync state. The card, the tray, the quit question and the watchdog all take their state from what that check recorded (#263), so they cannot disagree.

**Tech Stack:** Electron main (TypeScript, vitest), React renderer (FSD), i18next (7 locales). No new dependency.

**Spec:** Issues #261 and #262. Builds on #263 (`feat/full-node-progress`).

## Global Constraints

- Ships in a patch release after 2.0.0. Nothing is merged before 2.0.0 is released, and #263 merges first.
- HTTP RPC is never turned on against the setting. geth's start arguments do not change.
- The rule for when the local node serves reads (`isLocalNodeCaughtUp`) does not change.
- No change to Nimbus's arguments, its supervision, the validator keys or doppelganger detection.
- User-facing text in all 7 locales (`de en es id ja ru zh`). Indonesian uses "Anda".
- No internal addresses, host names or personal names in code, tests, issues or the PR.
- Tests RED first. Edits only with the Edit/Write tools: no heredoc, `sed -i`, `prettier --write` or `eslint --fix`.
- Tests touch neither the soak desktop nor the devnet. No validator key, deposit or transaction.

## What the code does today

All by reading the code, unless it says "observed".

- `callGethRpc` sends `eth_*` and `net_*` through the endpoint selector. The selector returns the local node only once it has caught up. So `readNodeStatus` (tray, quit question), `readSyncProgress` (watchdog) and `useSyncStatus` (dashboard) read a server until then.
- The dashboard card also hides when the servers do not answer (`isConnected`), even while the local node syncs.
- `eth_blockNumber` stays 0 during the whole first snap sync (observed on geth 1.17.11). Today's watchdog compares that number. **Pointing it at the local node without another change would re-register the peers after 5 minutes, restart geth and Nimbus after 10, and ask for a resync after 15, during a healthy first sync.**
- `eth_syncing: false` also means "no target from Nimbus yet". `readGeth` (#263) already tells the two apart.
- With HTTP off, the 12 s check fails on every tick, so the local node never serves reads.
- Changing the HTTP setting does not restart geth. It applies at the next geth start, so the setting and the running geth can differ. The IPC endpoint does not have this problem.
- In a dev run with `MAIN_VITE_DEVNET_RPC` set, the "local" endpoint is that RPC URL, not the local geth. The IPC endpoint is always the local one.

Two more readers have the same cause, but the issues do not name them:

- **Backup after a resync** (`chainResyncIpc.ts`, `readHeadBlock`): the backup of the old chain data is deleted once the "new chain" passes the old head. In full mode that head comes from a server until the node has caught up, so the backup can be deleted while the new chain is still empty.
- **Health check after a crash recovery** (`gethRecovery.ts`, `restartAndVerify`): it asks for `eth_blockNumber`, which a server answers. A broken geth can pass. Without a server connection, a healthy geth fails, and the recovery goes on to set the chain data aside and resync.

## What changes in node and validator behavior

| Situation                                            | Today                                     | After                                                                                        |
| ---------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| First sync, moving                                   | Watchdog sees the server and does nothing | Watchdog sees geth's own progress and does nothing                                           |
| geth has a target and peers, but nothing moves       | Nothing happens                           | 5 min: re-register peers. 10 min: **restart geth and Nimbus**. 15 min: "needs resync" banner |
| geth waits for Nimbus, or Nimbus stands still (#258) | Nothing happens                           | Nothing happens. Settings shows it (#263)                                                    |
| geth or Nimbus does not answer                       | Nothing happens                           | Nothing happens                                                                              |
| Node caught up                                       | Reads go over HTTP                        | Reads go over IPC                                                                            |
| Node caught up, HTTP off                             | Reads go to the servers                   | Reads go to the local node over IPC                                                          |

geth, Nimbus and the validator start, stop and sync as before.

## What could affect a running validator

1. **An automatic restart, which can now really happen during a sync.** It stops Nimbus too, and doppelganger detection then waits at least 2 full epochs after the node is in sync before it attests. The guard: the watchdog never counts geth as behind while Nimbus is in sync with a verified head, or when Nimbus does not answer. So a validator that can attest is not restarted. A validator on a stuck geth is already offline, and the restart is the attempt to bring it back.
2. **A wrong stall during a healthy sync.** Every field of geth's `eth_syncing` answer counts as progress, not only the block, and a wait for headers pauses the clock. On the devnet, healing took 9 s. On a chain with a large state it is not tested. A phase with peers and a target in which no field moves for 10 minutes would cause one needless restart, on a node that cannot attest yet.
3. **Repeated restarts.** If geth moves a little after each restart and then sticks again, a restart can come about every 10 minutes. This is today's rule and it stays. The node cannot attest in that state.
4. **Load on geth.** The app's reads move from HTTP to IPC in the same geth process. Nimbus talks to geth over the engine API, which does not change.

## Decisions for the ACC

Each has a recommendation. The tasks below follow it.

- **D1. Always use IPC for the local node, not only when HTTP is off.** Recommended: always. It is one path, and it does not depend on whether the setting matches the running geth. Cost if wrong: a fault in the IPC client affects every full node instead of only those with HTTP off. If no private IPC endpoint could be prepared, HTTP on loopback stays the fallback.
- **D2. The watchdog may restart geth and Nimbus while a validator key is loaded.** Recommended: yes, with the guard above. The alternative is to show only the banner when a key is loaded. That never costs a restart, but a stuck validator stays offline until the user acts.
- **D3. Fix the backup and health check readers here too (Task 6).** Recommended: yes. They have the same cause, and one of them can delete a backup too early. Leaving them out means a separate issue.
- **D4. Leave the explorer index out.** With HTTP off, its worker cannot read the local node, today and after this plan, so the miner statistics stay empty. It sends batches of up to 100 blocks and needs its own transport. Recommended: a separate issue.
- **D5. Leave the peer tile on the dashboard and in the sidebar.** It shows the peer count of whichever node serves the app's reads. #261 names only the tray's count.

## Additions from the ACC (2026-12-26)

The plan is approved with all five recommendations. These rules come on top, and win where a task says otherwise.

- **A1. One watchdog restart per sync.** Once the watchdog has restarted the node, a later stall shows the banner instead of another restart, also when geth moved a little in between. Only a node that reached the end of its sync gets a new restart. This replaces "Repeated restarts" above.
- **A2. No answer is no proof.** A failed or missing answer from geth or Nimbus never leads to a restart, a resync, or chain data being set aside or deleted. In the watchdog it restarts the clock. After a crash recovery, only a geth that exits or reports damage again counts as broken. So the RPC health check in Task 6 goes away: a good answer decided nothing, and a missing one must not.
- **A3.** The two extra bugs are #264, the explorer index is #265. Each of the two bugs gets a failing test first.

## Review Focus

- The dApp bridge reaches geth over an endpoint that also serves `admin_*` and `miner_*`: these must be refused at the endpoint too (Task 1).
- A large answer over IPC (a block with many transactions, many logs) must not block the main process (Task 1).
- geth stops during a call: the read must move to a server, as it does with HTTP (Task 2).
- The step must survive the wait after the watchdog's own restart, or the escalation starts over each time (Task 4).
- No connection to the servers during a sync: the card must still show the local sync (Task 5).

## File Structure

| File                                                                                        | Change                                                                      |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `src/main/geth/rpc/gethIpcClient.ts`                                                        | `requestGethIpc`, which rejects on transport errors; `callGethIpc` wraps it |
| `src/main/geth/rpc/localGeth.ts` (new)                                                      | `callLocalGeth`: the app's own geth, never a server                         |
| `src/main/network/gatewayHttp.ts`                                                           | `RoutedEndpoint.callRpc`, used by `postJsonRpc`                             |
| `src/main/node/localNodeWatch.ts`                                                           | The local endpoint uses `callLocalGeth`; samples without a selector too     |
| `src/main/node/fullNodeProgress.ts`                                                         | `lastSample()`                                                              |
| `src/main/geth/rpc/syncProgress.ts`                                                         | From RPC reads and total difficulty to a pure function of a sample          |
| `src/main/geth/recovery/syncStallWatchdog.ts`                                               | Compares a progress key; pauses while geth waits                            |
| `src/main/geth/rpc/nodeStatus.ts`, `src/main/app/tray.ts`, `quitConfirmation.ts`            | Local state in full mode                                                    |
| `src/renderer/src/features/node-status/`, `pages/dashboard/ui/node-sync-card.component.tsx` | The card reads the recorded progress                                        |
| `src/main/geth/recovery/gethRecovery.ts`, `src/main/ipc/chainResyncIpc.ts`                  | D3                                                                          |

---

### Task 1: Reach the local geth over IPC

**Files:** Create `src/main/geth/rpc/localGeth.ts`. Modify `gethIpcClient.ts`, `rpcUtils.ts`. Test `localGeth.test.ts`, `gethIpcClient.test.ts`.

**Interfaces — Produces:**

- `class GethUnreachableError extends Error` and `requestGethIpc(socketPath: string, method: string, params: readonly unknown[], timeoutMs: number): Promise<JsonRpcEnvelope>` in `gethIpcClient.ts`. It rejects with `GethUnreachableError` on a connection error, a timeout, an early close or malformed JSON. A node error is an answer and resolves.
- `callGethIpc` keeps its signature and never rejects.
- `getConfiguredGethIpcPath(): string | null` in `rpcUtils.ts`.
- `callLocalGeth(method: string, params: readonly unknown[], timeoutMs: number): Promise<JsonRpcEnvelope>` in `localGeth.ts`. Rejects with `GethUnreachableError`.

- [ ] **Step 1: Write the failing tests** against a real `node:net` socket server, as `gethIpcClient.test.ts` does:
  - "answers over IPC while nothing listens on the HTTP port": result `false` for `eth_syncing`
  - "refuses admin_, miner_ and signing methods without connecting": for `admin_addPeer`, `miner_start`, `eth_sendTransaction` the envelope has error code `-32601` and the server saw 0 connections
  - "rejects when the socket is gone" and "rejects when geth closes before it answers": `GethUnreachableError`
  - "resolves a node error": `{ error: { code: -32000, message: "boom" } }`
  - "falls back to loopback HTTP when no IPC path is set": the request goes to `http://127.0.0.1:<port>`, also with a devnet config set
  - "splits a large answer once": an answer of 8 MB in 64 KB chunks calls `splitJsonLines` once
- [ ] **Step 2:** Run `npx vitest run src/main/geth/rpc`. Expected: FAIL, `localGeth` not found.
- [ ] **Step 3: Implement.** The allowlist is `isPublicReadMethod`. The client collects chunks and splits only when a chunk contains a newline.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rpc): reach the local geth over its private ipc endpoint`

### Task 2: Serve the app's reads and the caught-up check over IPC (#262)

**Files:** Modify `gatewayHttp.ts`, `localNodeWatch.ts`. Test `gatewayRpc.test.ts`, `localNodeWatch.test.ts`.

**Interfaces:**

- Consumes: `callLocalGeth`.
- Produces: `RoutedEndpoint.callRpc?: (method: string, params: readonly unknown[], timeoutMs: number) => Promise<JsonRpcEnvelope>`. When set, `postJsonRpc` uses it instead of `fetch`, and turns `GethUnreachableError` into `GatewayUnreachableError`.

- [ ] **Step 1: Write the failing tests**
  - "a caught-up node joins the selector while HTTP refuses connections": `setLocalEndpoint` called with id `local`
  - "eth_getBalance is answered over IPC once the local node is selected"
  - "a read moves to a server when geth's socket closes": the server's result is returned and the selector dropped `local`
  - "a node error from geth stays an answer": no failover
  - "records a sample without a selector": `gatewayHeadSlot` is null and the progress has lines
- [ ] **Step 2:** Run `npx vitest run src/main/network src/main/node`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** `localEndpoint()` sets `callRpc: callLocalGeth`. `tick()` no longer returns early without a selector: the gateway head is null and no endpoint is set.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `fix(node): see a caught-up local node when http rpc is off`

### Task 3: Turn a local sample into a stall reading (#261)

**Files:** Modify `fullNodeProgress.ts`, `syncProgress.ts`. Test `fullNodeProgress.test.ts`, `syncProgress.test.ts`.

**Interfaces — Produces:**

- `fullNodeProgress.lastSample(): LocalNodeSample | null`. Null after `enter`, `clear` and before the first check.
- `type SyncProgress = { readonly state: "ok" | "waiting" } | { readonly state: "behind"; readonly progressKey: string; readonly peers: number }`
- `toSyncProgress(sample: LocalNodeSample | null): SyncProgress | null`. Pure. `readSyncProgress` and `highestPeerDifficulty` are removed.

- [ ] **Step 1: Write the failing tests** with the fixtures `gethAt` and `nimbusAt`:

| Sample                                                     | Result                            |
| ---------------------------------------------------------- | --------------------------------- |
| null, geth unreadable, Nimbus unreadable, or peers unknown | `null`                            |
| geth 50 of 100, Nimbus optimistic, 2 peers                 | `behind`, peers 2                 |
| Same block, `healedTrienodes` differs                      | a different `progressKey`         |
| Only `highestBlock` differs                                | the same `progressKey`            |
| geth 50 of 100, Nimbus in sync and `is_optimistic: false`  | `ok`                              |
| `eth_syncing` false and the head not verified              | `waiting`                         |
| Block 0 of 0                                               | `waiting`                         |
| Only indexing left (no higher target)                      | `ok`                              |
| geth in sync, Nimbus 200 slots behind                      | `ok` or `waiting`, never `behind` |

- [ ] **Step 2:** Run `npx vitest run src/main/geth/rpc src/main/node`. Expected: FAIL.
- [ ] **Step 3: Implement** on top of `readGeth`, which already gives the state and the key.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** together with Task 4, because the watchdog's input type changes.

### Task 4: Let the watchdog watch the local node (#261)

**Files:** Modify `syncStallWatchdog.ts`, `nodeRecovery.ts`. Test `syncStallWatchdog.test.ts`, `nodeRecovery.test.ts`.

**Interfaces — Consumes:** `toSyncProgress`, `fullNodeProgress.lastSample`.

- [ ] **Step 1: Write the failing tests.** The existing cases keep their meaning, with `progressKey` in place of `localBlock`. New:
  - "does nothing during a snap sync whose block number stays 0": 60 minutes, the state fields move on each poll, no step
  - "does nothing while geth waits for a target": 60 minutes, no step
  - "keeps the step while geth waits after the restart": restart at 10 min, 3 min `waiting`, then `behind` with one key for 5 min gives "needs resync", and `restartNode` was called once
  - "never restarts while Nimbus is in sync with a verified head": 60 minutes, `restartNode` not called
  - "a server's rising head does not hide a stuck local geth": with a selector that answers rising blocks, the first step comes after 5 minutes
- [ ] **Step 2:** Run `npx vitest run src/main/geth/recovery`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** A changed key is movement. `ok` clears the step. `waiting` restarts the clock and keeps the step. `null` changes nothing, as today. Windows, steps and `isLifecycleBusy` stay.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `fix(recovery): watch the local geth for a stalled sync`

### Task 5: Show the local node in the tray, the quit question and the dashboard (#261)

**Files:** Modify `nodeStatus.ts`, `tray.ts`, `shellText.ts`, `quitConfirmation.ts`, `src/bridge/types.ts`, `shell-text.hook.ts`, 7 × `locales/*/common.json`, `sync-status.util.ts`, `sync-status.types.ts`, `sync-status.hook.ts`, `node-sync-card.component.tsx`, `rpc.client.ts`. Create `nodeStatus.test.ts`. Extend the tests next to the others.

**Interfaces — Produces:**

- `NodeStatus` gains `readonly isWaiting: boolean`.
- `localNodeStatus(progress: FullNodeProgress | null, sample: LocalNodeSample | null): NodeStatus`. `readNodeStatus` uses it in full mode. Light mode keeps today's reads.
- `ShellText.trayWaiting`: "Getting ready to sync"
- `deriveSyncStatus(prev: SyncTracker, progress: FullNodeProgress, timestampMs: number): SyncStep`
- `useSyncStatus(): SyncStatus | null`. Null before the first answer and when main has no progress.

- [ ] **Step 1: Write the failing tests**

| Progress                         | Tray                  | Quit question | Card                      |
| -------------------------------- | --------------------- | ------------- | ------------------------- |
| null                             | Node offline          | no            | hidden                    |
| Preparing, downloading, starting | Getting ready to sync | yes           | "Syncing from network..." |
| geth 50 of 100                   | Syncing 50%           | yes           | blocks 50 / 100, bar, ETA |
| geth waiting, Nimbus 40%         | Syncing 40%           | yes           | "Syncing from network..." |
| geth waiting, Nimbus in sync     | Getting ready to sync | yes           | "Syncing from network..." |
| geth waiting or syncing, 0 peers | as above, Peers: 0    | yes           | no-peers text             |
| geth unreadable                  | Node offline          | no            | "Syncing from network..." |
| ready                            | Synced                | no            | hidden                    |

Also: the tray's peer count is the local geth's; the card shows with `isConnected={false}`; the ETA does not change between two polls that carry the same check; a stalled geth shows no ETA; every locale has `trayWaiting`.

- [ ] **Step 2:** Run `npx vitest run src/main/app src/main/geth/rpc src/renderer/src/features/node-status src/renderer/src/pages/dashboard`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** The card polls the existing `getFullNodeProgress`. A rate sample is added only when the block changed. `fetchSyncingStatus`, `SyncingDto` and the synced debounce are removed when nothing else uses them, because `ready` is already decided in main.
- [ ] **Step 4:** Same command plus the i18n audit. Expected: PASS.
- [ ] **Step 5: Commit** `fix(node): show the local node's sync in the dashboard and tray`

### Task 6: Ask the local geth after a recovery and a resync (D3)

**Files:** Modify `gethRecovery.ts`, `nodeRecovery.ts`, `chainResyncIpc.ts`. Test `gethRecovery.test.ts` and the existing chain resync tests.

**Interfaces:** `GethRecoveryDeps.resolveRpcPort` becomes `isGethAnswering: () => Promise<boolean>`, wired to `callLocalGeth("eth_blockNumber", [], RPC_HEALTH_TIMEOUT_MS)`. `readHeadBlock` uses `callLocalGeth`.

- [ ] **Step 1: Write the failing tests**
  - "recovers without a server connection when geth answers"
  - "does not count as recovered when only a server answers"
  - "keeps the backup while the local head is 0, whatever the server's head is"
  - "deletes the backup once the local head passes the old one"
- [ ] **Step 2:** Run `npx vitest run src/main/geth/recovery src/main/ipc`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** With neither IPC nor HTTP there is nothing to ask, and the check passes on a running process, as it does today with HTTP off.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `fix(recovery): ask the local geth after a recovery or resync`

### Task 7: Check against a real geth on this laptop

**Files:** Create `src/main/node/localNodeSync.e2e.test.ts`. It runs only with `LOCAL_NODE_E2E=1`.

The test starts two pinned geth processes on loopback. They use `--nodiscover`, `--netrestrict 127.0.0.0/8`, free ports, temporary folders and a private genesis with its own chain ID. The test plays the consensus client over the engine API: it builds a chain on the first geth and gives the second one its head. A small local HTTP server answers Nimbus's two routes. No Nimbus, no validator, no server and no outside peer takes part.

- [ ] **Step 1: Write the test**
  - The second geth runs without `--http`. A TCP connection to its HTTP port is refused before and after the run.
  - While it syncs from the first, the recorded progress and the tray status are never "synced", although the fake server reports itself in sync.
  - Once it has the head and the fake Nimbus reports a verified head, the local node joins the selector and `eth_getBlockByNumber` is answered over IPC with the right hash.
  - `admin_addPeer` through the endpoint is refused.
  - The real `eth_syncing` answers go through `toSyncProgress`. The watchdog takes no step.
  - When geth is stopped, the next read goes to the fake server.
- [ ] **Step 2:** Run `LOCAL_NODE_E2E=1 npx vitest run src/main/node/localNodeSync.e2e.test.ts`. Expected: PASS, and no geth from this test is left running.
- [ ] **Step 3: Commit** `test(node): check local sync over ipc with a real geth`

### Final checks

- [ ] Typecheck, format check, i18n audit, FSD lint, the full test suite and the build pass. No new oxlint error on added lines.
- [ ] One review of the whole branch, one fix pass.
- [ ] PR from `fix/local-node-state` into `MainPoS`, stacked on #263. Not merged. Its first line says that it waits for the 2.0.0 release and for #263.

## What these tests cannot show

- A stall on a real chain: the watchdog's timing is tested with a fake clock.
- Healing on a chain with a large state.
- A running validator: the guard is tested with recorded Nimbus answers, without a key.
- The dashboard and the tray in the running app. They are tested as components. A run of the whole app needs servers and bootnodes, so it would touch the devnet. It is not part of this plan.
- Windows named pipes: the IPC client already uses them for `admin_*`, but the new path is tested on Linux only.
- The non-English texts need a check by native speakers.
