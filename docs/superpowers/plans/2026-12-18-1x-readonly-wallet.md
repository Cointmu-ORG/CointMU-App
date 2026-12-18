# 1.11.0 read-only wallet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The 1.x desktop app reads from the CointMU servers instead of a local geth. It spawns no node, hides mining, sends nothing, and keeps working on the PoS chain after the relaunch.

**Architecture:**

- A main-process server client (ordered failover, 3 s timeout, read allowlist) replaces the local HTTP transport behind `callGethRpcRaw`. Every existing reader keeps its call.
- The explorer worker gets the URL list.
- Startup drops the node lifecycle.
- The renderer hides node-only UI, disables sends, and shows a server-reachability state.

**Tech Stack:** Electron 41 + electron-vite, TypeScript strict, React 19, vitest, i18next (7 locales), oxlint, steiger.

**Spec:** `docs/superpowers/specs/2026-12-18-1x-readonly-wallet-design.md`

## Global Constraints

- **Branch:** `fix/1x-readonly-wallet` from `origin/main`; the PR goes into `main`, never MainPoS.
- **Edits:** only with the Edit/Write tools. Commit messages via `git commit -F <file>`. Real husky hook, no `--no-verify`.
- **No internal addresses:** none in code, tests, fixtures, commits or the PR. Test URLs use `http://rpc-a.test.invalid:8585`-style hosts.
- **Server list:** `MAIN_VITE_LEGACY_RPC_URLS` = comma-separated `http(s)://` URLs, from repository variable `LEGACY_RPC_URLS`.
- **Timeout:** per-endpoint `SERVER_TIMEOUT_MS = 3000`.
- **Locales:** every new string in en, de, es, id, ja, ru, zh. Indonesian addresses the user as "Anda".
- **Notice copy (en):** "Sending is turned off in this version. It returns in CointMU 2.0 after the move to Proof of Stake."
- **Unreachable copy (en):** "Can't reach the CointMU servers. Connect to the campus network or VPN, then try again."
- **Version:** 1.11.0 (`npm version 1.11.0 --no-git-tag-version`; the `version` script syncs the release files).
- **Gates:** format:check, typecheck, test, i18n:audit, build, oxlint/steiger summary unchanged or better, CodeQL.
- **New tests:** fail first with an assertion (not an import/compile error) against the old code.

## Review Focus

1. A send through the browser extension bridge while the UI is read-only. Expected: refused in main with a JSON-RPC error. Test in Task 2.
2. The first server hangs and the second answers. Expected: the answer comes within about 3 s, and the next call starts at the second server. Test in Task 1.
3. Every server refuses or is down. Expected: the renderer gets an error envelope (no throw), and the reachability flips to unreachable once. Tests in Task 1 and Task 4.
4. `eth_coinbase`, `eth_mining`, `eth_hashrate` are missing on geth 1.17. Expected: callers treat the result as absent and no screen breaks. Test in Task 6.
5. Build without `LEGACY_RPC_URLS`. Expected: the release build fails, naming the variable. Dev and test builds start and show the unreachable state. Tests in Task 1 (parse) and Task 8 (workflow guard).

---

### Task 1: Server RPC client (main)

**Files:**

- Create: `src/main/serverRpc/serverUrls.ts`, `src/main/serverRpc/readMethods.ts`, `src/main/serverRpc/serverRpcClient.ts`, `src/main/serverRpc/serverRpc.ts`
- Test: `src/main/serverRpc/serverUrls.test.ts`, `src/main/serverRpc/serverRpcClient.test.ts`
- Modify: `src/main/env.d.ts` (`MAIN_VITE_LEGACY_RPC_URLS?: string`)

**Interfaces:**

- Produces:
  - `parseServerUrls(raw: string | undefined): readonly string[]`. It returns `[]` for an unset or empty value. It throws `ServerUrlsError` naming the bad entry when an entry is not an `http:` or `https:` URL.
  - `isServerReadMethod(method: string): boolean`. The allowlist is `eth_blockNumber`, `eth_chainId`, `eth_gasPrice`, `eth_syncing`, `eth_getBlockByNumber`, `eth_getBlockByHash`, `eth_getBalance`, `eth_getTransactionCount`, `eth_getTransactionByHash`, `eth_getTransactionReceipt`, `eth_getCode`, `eth_call`, `eth_getLogs`, `net_version`, `net_peerCount`, `web3_clientVersion`.
  - `class ServerRpcClient(urls: readonly string[], timeoutMs = SERVER_TIMEOUT_MS)`:
    - `call(method: string, params: unknown[], timeoutMs?: number): Promise<JsonRpcEnvelope>` never rejects. It refuses non-read methods with code `-32601`. It tries the endpoints starting at the last good one.
    - `postBatch(body: readonly unknown[], signal: AbortSignal): Promise<unknown>` uses the same failover and throws `ServerUnreachableError` when every endpoint fails.
    - `reachability(): ServerReachability` returns `"unknown" | "reachable" | "unreachable"`.
    - `onReachabilityChange(listener: (r: ServerReachability) => void): () => void`.
  - `getServerRpc(): ServerRpcClient` is a lazy singleton over `parseServerUrls(import.meta.env.MAIN_VITE_LEGACY_RPC_URLS)`. A bad value is logged, and the client gets an empty list.
  - Failover counts a network error, a timeout or a non-JSON reply. A JSON-RPC error reply is an answer, and the client does not fail over on it.

- [ ] **Step 1: failing tests**
  - `parseServerUrls`:
    - `"http://a.test.invalid:8585, https://b.test.invalid"` gives two trimmed URLs;
    - `""` and `undefined` give `[]`;
    - `"ftp://x"` throws a `ServerUrlsError` whose message contains `ftp://x`.
  - Client, with `vi.stubGlobal("fetch")`:
    - "falls over to the second server when the first times out": the first fetch never resolves, the second returns `{result:"0x1"}`. Expect `{result:"0x1"}` within the fake-timer advance of 3000 ms. A second call hits the second URL first.
    - "returns the server's JSON-RPC error without failing over".
    - "refuses eth_sendRawTransaction without any fetch": code -32601, fetch not called.
    - "reports unreachable once when every server fails": the listener is called once with `"unreachable"`, and the envelope has an error.
    - "an empty URL list answers an error and reports unreachable".
- [ ] **Step 2:** `npx vitest run src/main/serverRpc` fails with assertion or import errors. Expected: red, since the module is new. The "fail with an assertion" rule applies to behaviour changes of existing code (Tasks 2–7).
- [ ] **Step 3:** implement the four files.
- [ ] **Step 4:** `npx vitest run src/main/serverRpc` passes.
- [ ] **Step 5:** commit `feat(rpc): add a server rpc client with ordered failover and a read allowlist`.

### Task 2: Route every main-process read to the servers

**Files:**

- Modify: `src/main/geth/rpc/rpcUtils.ts`. The non-privileged branch calls `getServerRpc().call(method, params, timeoutMs)`. The privileged branch returns `internalErrorEnvelope("the local node is not used in 1.11")`. `rpcPort` stays in the signature (unused, documented).
- Test: `src/main/geth/rpc/rpcUtils.test.ts` (new or extended).
- Test: `src/main/extension/extensionBridgeRpc.test.ts`: "a raw transaction from the extension is refused in read-only mode".

**Interfaces:**

- Consumes: `getServerRpc()` (Task 1).
- Produces: unchanged `callGethRpcRaw` and `callGethRpc` signatures.

- [ ] **Step 1: failing tests**
  - `callGethRpcRaw(0, "eth_blockNumber")` calls the mocked `getServerRpc().call` and never calls a `127.0.0.1` fetch.
  - `callGethRpcRaw(0, "eth_sendRawTransaction", ["0x…"])` gives an error envelope.
  - `callGethRpcRaw(0, "miner_start")` gives an error envelope without IPC.
  - Bridge: `handleBridgeRpc` with `eth_sendRawTransaction` answers an error.
- [ ] **Step 2:** run them. They fail on assertions: the old code fetches 127.0.0.1.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** the tests pass, and `npx vitest run src/main` stays green. Update existing tests that asserted the local transport (the behaviour changed on purpose; say so in the commit body).
- [ ] **Step 5:** commit `feat(rpc): read from the cointmu servers instead of the local node`.

### Task 3: Explorer index reads from the servers

**Files:**

- Modify:
  - `src/main/explorerIndex/blockSource.ts`: `createHttpBlockSource(getUrls: () => readonly string[])`, where `postBatch` uses `new ServerRpcClient(urls).postBatch`.
  - `indexWorkerProtocol.ts`: `rpcPort` becomes `rpcUrls: readonly string[]`.
  - `indexWorker.ts`.
  - `explorerIndexService.ts`: `rpcUrls: getServerRpc().urls`.
- Modify: `ServerRpcClient` exposes `readonly urls`.
- Test: `blockSource.test.ts` (extend).

- [ ] **Step 1: failing tests**
  - "chainHead falls over to the second URL".
  - "parseBlock accepts a recorded geth 1.17 PoS block" (fixture from Task 6, `difficulty 0x0`, no `totalDifficulty`): it returns the number, hash and miner (the fee recipient).
- [ ] **Step 2:** red on assertions.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** green.
- [ ] **Step 5:** commit `feat(explorer): index blocks from the cointmu servers`.

### Task 4: Startup without the node; server reachability to the renderer

**Files:**

- Modify `src/main/app/index.ts`:
  - drop `runNodeStartup`, `attachNodeRecovery`, `MiningController`, `watchGethPriority`, `resolveGethPorts`;
  - send `STARTUP_DONE` right after `createWindow`;
  - call `startExplorerIndex()` and `startTokenScan` at startup;
  - pass the extension server its port argument unchanged.
- Modify `traySetup.ts`: no mining items; the miningController parameter goes. Modify `quitConfirmation.ts`: no geth wait.
- Create `src/main/ipc/serverIpc.ts`: `registerServerHandlers(win: BrowserWindow): void`. It handles `SERVER_CHANNELS.GET_REACHABILITY` and pushes `SERVER_CHANNELS.REACHABILITY` on change.
- Modify `src/bridge/ipc-channels.ts`: `SERVER_CHANNELS = { GET_REACHABILITY: "server:get-reachability", REACHABILITY: "server:reachability" }`.
- Modify `src/preload/index.ts` and `index.d.ts`: `window.api.servers.getReachability(): Promise<ServerReachability>` and `onReachability(cb): () => void`.
- Move `ServerReachability` into `src/bridge/types.ts`.
- Test: `serverIpc.test.ts`; adjust `tray.test.ts`, `entryOrder.test.ts` and quit tests where they asserted the node lifecycle.

- [ ] **Step 1:** failing tests:
  - "pushes reachability changes to the window";
  - "the tray menu has no mining item";
  - "quit does not wait for geth".
- [ ] **Step 2:** red on assertions.
- [ ] **Step 3:** implement. Remove imports that become unused; leave the geth modules in the tree (2.0 work uses them).
- [ ] **Step 4:** `npm run typecheck && npx vitest run src/main` passes.
- [ ] **Step 5:** commit `feat(app): start without the local node and report server reachability`.

### Task 5: Renderer: hide mining and node-only UI, show server state, disable sends

**Files:**

- Modify:
  - `src/renderer/src/app/App.tsx`: no Mining route, no `MiningAutoStartBanner`, no `useMiningLogStream`; an `<ServersUnreachable />` gate around the wallet and explorer pages.
  - `widgets/layout/ui/sidebar.component.tsx`: no Mining item.
  - The settings panels: hide the bootnode, chain data, resync and priority panels.
  - `shared/model/useAppStore.ts`: stop polling `eth_mining` and `eth_hashrate`.
- Create `src/renderer/src/features/servers/` (FSD slice):
  - `api/servers.service.ts`;
  - `lib/server-reachability.hook.ts`: `useServerReachability(): ServerReachability`;
  - `ui/servers-unreachable.component.tsx`;
  - `ui/server-status.component.tsx`;
  - `index.ts`.
- Modify the three send buttons (`dashboard-header`, `wallet-overview-card`, `account-hero-card`): `disabled`, `aria-describedby` to the notice, and the notice text under or next to the button. `send-modal` renders the notice and no form if it is opened anyway.
- Locales: `common.json` (servers.*) and `wallet.json` (send.disabledNotice) in 7 languages.
- Test:
  - `servers-unreachable.component.test.tsx`: renders the unreachable copy for `"unreachable"`, and the children otherwise.
  - send-button test: the button is disabled and the notice is shown.
  - send-modal test: no password field.

- [ ] **Step 1:** failing tests (red on assertions: the buttons are enabled today).
- [ ] **Step 2:** implement.
- [ ] **Step 3:** `npm run typecheck && npx vitest run src/renderer && npm run i18n:audit && npx steiger ./src/renderer/src` pass.
- [ ] **Step 4:** commit `feat(ui): read-only wallet: no mining, no sends, server state`.

### Task 6: Post-merge read compatibility (recorded fixtures)

**Files:**

- Create `src/main/serverRpc/fixtures/geth117-postmerge.json`: the recorded devnet calls (geth 1.17, chain 19129), plus `syntheticTransaction` and `syntheticReceipt` entries marked `"synthetic": true`.
- Create `src/main/serverRpc/postMerge.test.ts`:
  - `parseBlock` on the latest, finalized and genesis blocks;
  - the `syncProgress` reader with a block without `totalDifficulty`;
  - the activity scanner with PoS blocks and an `eth_coinbase` method-not-found error: it finds the synthetic transaction and does not throw;
  - the token-scan log parser with the recorded empty `eth_getLogs`;
  - the deposit contract `eth_call` decode.
- Modify the code those tests show breaking (expected: `syncProgress.ts` totalDifficulty, `activityScanner.ts` coinbase).
- Renderer: `fetchDifficulty` keeps working (0). The dashboard hashrate tile shows "—" when null. The explorer column label `explorer:miner` reads "Block producer" in 7 locales.

- [ ] **Step 1:** failing tests.
- [ ] **Step 2:** fix only what fails.
- [ ] **Step 3:** green.
- [ ] **Step 4:** commit `fix(rpc): accept geth 1.17 post-merge responses`.

### Task 7: Migration banner fallback

**Files:**

- Modify the `features/announcements` banner: when the feed status is unreachable or not configured, show the static `announcements.migrationFallback` text (7 locales):
  - en: "CointMU moves to Proof of Stake. The chain pauses on Jan 5 and restarts about Jan 24. Your balance is safe. Sending returns in CointMU 2.0."
- Test: "shows the static migration text when the feed is unreachable", and "the feed banner replaces the fallback when the feed answers".

- [ ] **Step 1:** red.
- [ ] **Step 2:** implement.
- [ ] **Step 3:** green.
- [ ] **Step 4:** commit `feat(announcements): static migration text when the feed is unreachable`.

### Task 8: Release wiring and version

**Files:**

- Modify `.github/workflows/release.yml`:
  - `MAIN_VITE_LEGACY_RPC_URLS: ${{ vars.LEGACY_RPC_URLS }}`;
  - a step before the build: `if [ -z "$LEGACY_RPC_URLS" ]; then echo "::error::repository variable LEGACY_RPC_URLS is unset or empty: the 1.11 read-only app needs the servers' RPC list"; exit 1; fi`.
- Version 1.11.0 via `npm version 1.11.0 --no-git-tag-version` (the `version` hook syncs the release files). Check the diff touches only the version fields.
- Release notes / CHANGELOG entry if the repo keeps one.

- [ ] **Step 1:** implement.
- [ ] **Step 2:** check the release.yml step by running its shell line with the variable empty and set.
- [ ] **Step 3:** commit `build(release): require LEGACY_RPC_URLS and bump to 1.11.0`.

### Task 9: Gates and PR

- [ ] **Step 1:** run `npm run format:check && npm run typecheck && npm test && npm run i18n:audit && npm run build`, plus the oxlint/steiger summary against main.
- [ ] **Step 2:** grep the diff and the fixtures for private IPv4 and host names.
- [ ] **Step 3:** push and open the PR into main. The body has the version proposal and the maintainer steps (set `LEGACY_RPC_URLS` before tagging). Do not merge.
