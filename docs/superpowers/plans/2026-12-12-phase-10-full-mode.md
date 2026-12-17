# Phase 10: Full node mode (geth PoS + Nimbus) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** ACC'd by the maintainers on 2026-12-12, with the answers in "Maintainer answers" below.

**Goal:** Full node mode runs the pinned geth 1.17.11 and Nimbus 26.11.2 on the profile's PoS chain, checkpoint-syncs from two agreeing gateways, refuses to start when it cannot run safely, and switches with light mode while the app runs.

**Architecture:** Phase 10 ships as three PRs into `MainPoS`, each started only after the previous one is merged. 10a builds the process lifecycle on top of phase 9 (`orphanedGeth.ts`, `nodePidFile.ts`, `ports.ts`, `node-supervisor`) and phase 7 (`nodeBinaries/`). 10b adds the checkpoint and the pre-start refusals. 10c adds the live switch and the UI.

**Tech Stack:** Electron main (TypeScript, vitest), Go (`native/node-supervisor`), React renderer (FSD, steiger), i18next (7 locales), GitHub Actions.

**Spec:** `docs/node-architecture-2.0.md` sections 1.4, 2.3, 2.4, 2.5, 2.6, 3.3, 6 and 7.2; issue #200 and its comments (GLOAS input, phase 9 open items).

## Global Constraints

- geth `1.17.11` and Nimbus `26.11.2`, only through `resources/node-binaries/pins.json` (phase 7). The binary sha256 is checked again before every spawn (doc 2.2 step 5).
- Engine API, HTTP RPC, Nimbus REST and keymanager bind `127.0.0.1` only. Only P2P listens on all addresses.
- `--doppelganger-detection` is never passed (default true, N10). A test asserts the argument list.
- `--nat none` (geth) and `--nat=none` (Nimbus) (N16). No builder: `--payload-builder=false` (N17).
- The validator runs inside the beacon node. `nimbus_validator_client` is never used (O5).
- Network target: devnet 19129 only, with the chain config pinned in #228. Mainnet `chainParams` stays `null`, and full mode on 1912 fails closed with a clear message.
- No bootnodes means no start: the #229 guard covers the geth enodes **and** the Nimbus ENRs.
- No internal addresses, host names or personal names in code, commits, docs or PR text. Say "maintainers". The UI never names ZeroTier or an internal address.
- User-facing text in all 7 locales (`de en es id ja ru zh`). Indonesian uses "Anda".
- Validator copy rule (doc 3.3): never say that a validator in `doppelganger` signs "nothing".
- Tests RED first. Every PR passes `npm run typecheck`, `npm test`, `npm run lint:code` (no new findings over the `MainPoS` baseline taken at the branch point), `npm run lint:fsd`, `npm run format:check`, `npm run i18n:audit` and `npm run build` (then `git restore resources/extension.zip`).
- `Closes #200` does not work into `MainPoS`. #200 is closed by hand after 10c merges.

## Split and acceptance criteria (#200)

- **geth PoS arguments** (snap sync, loopback HTTP and engine API with JWT, `--nat none`) **and Nimbus arguments** (custom network dir, loopback REST and keymanager, fee recipient = wallet, no builder, doppelganger default): 10a, Tasks A3 and A5.
- **Start order** (orphans, prepare, geth ready, guard checks, Nimbus ready on `/eth/v1/node/health` 200/206, gate) **and the reverse stop order with grace periods** (Nimbus grace measured on the devnet): 10a, Tasks A4, A6, A8, A9, A10 and A12.
- **Nimbus crash handling** (exit 129 → key to `hold/`, blocked, restart without it; other exits restart with backoff, 3 in 10 minutes): 10a, Task A7.
- **Checkpoint sync** (finalized root from two agreeing gateways, `--external-beacon-api-url` and `--trusted-block-root`; off-campus behaviour decided): 10b, Tasks B1, B2 and B3.
- **Free disk and RAM checked before full mode is offered**: 10b, Task B4; shown by 10c, Task C3.
- **Fork-schedule check** (full mode refuses to start when a pinned client does not support a scheduled fork): 10b, Task B5.
- **Settings → Network → Node mode** (`node.mode`; light → full joins the selector as preferred source once synced; full → light warns about a running validator; failures leave light mode): 10c, Tasks C1, C2 and C3.
- **"Full node mode" button in the unreachable-gateway banner**: 10c, Task C4.
- **Tests for the new logic; all gates pass**: every PR.

The phase 9 open items posted on #200 land in 10a: Nimbus CTRL_C on Windows (Task A10), the measured Nimbus grace period (Task A12), and "Blockchain stopped" as the clean-stop evidence (Task A11). The settings data folder item is ruling R16 (10c).

## Rulings

Each ruling is a decision this plan makes where the doc leaves a choice, with what a wrong call costs. The PR bodies repeat the rulings each PR implements.

- **R1.** 10a reads `node.mode` from the store once at launch (default `light`; an invalid value gives `light`). No UI and no live switch until 10c. _Cost if wrong: low. Only someone who edits the settings file reaches full mode before 10c, on an unreleased branch._
- **R2.** Full mode on a profile whose `chainParams` is `null` (mainnet 1912 today) refuses before any download or spawn with `NodeBlockReason.CHAIN_CONFIG_PENDING`: "Full node mode isn't available on this network yet. Light mode keeps working." _Cost if wrong: low. A placeholder genesis can never start a node by mistake._
- **R3.** Nimbus ENRs come from the profile's pinned `boot_enr.yaml` plus a build-time `MAIN_VITE_BOOTNODE_ENR` (comma-separated), mirroring #229's `MAIN_VITE_BOOTNODE_ENODE`. No ENR gives the same `NO_BOOTNODES` block, and nothing is spawned. `release.yml` fails a 2.0 build when the repository variable `BOOTNODE_ENR` is empty, like `BOOTNODE_ENODE`. No user setting for ENRs in phase 10. _Cost if wrong: medium. It needs a new repository variable (Q2); without it every 2.0 release fails early, which is the intent._
- **R4.** geth's PoS genesis: when `<node>/geth/geth/chaindata` is absent, prepare runs `geth init --datadir <node>/geth <copied genesis.json>` once. When geth reports a genesis mismatch on an existing database, the start stops with an error. Nothing is deleted automatically. _Cost if wrong: low. A user with a stale devnet database (after a devnet reset) deletes it by hand until "Delete full node data" exists (D4)._
- **R5.** `jwt.hex` and `keymanager.token` are 32 random bytes as hex, mode 0600, written to a temp file and renamed. An existing file that is not 64 hex characters is replaced. Only our geth and Nimbus read them. _Cost if wrong: low._
- **R6.** Fee recipient = the wallet account selected at start. With no wallet, `--suggested-fee-recipient` is left out (10a has no validator keys; phase 12 sets it when a key is imported). _Cost if wrong: low. Rewards could go to another account of the same user, never to a third party._
- **R7.** The Nimbus orphan step fails closed in full mode: if a Nimbus of ours is still alive after the kill, nothing is spawned and the error state shows. Light mode keeps logging a failed 1.x orphan stop and going on, as today. _Cost if wrong: low. A stuck process blocks full mode until a restart; it never risks two Nimbus instances on one key._
- **R8.** 10a has no guard checks yet (phase 14). The guard step is a fail-closed placeholder: if `nimbus/validators/` is not empty, every key moves to `hold/` and Nimbus starts without keys. _Cost if wrong: low. No 2.0 build has keys before phase 12._
- **R9.** Exit 129 moves the keys to `hold/` only when `nimbus/validators/` holds a key. An exit 129 with no key is treated as any other exit. If a move fails, Nimbus is **not** restarted and the error state shows. Moved keys get `blocked` in a new store map `validator.keyStates` (pubkey → state); phase 14 owns the rest of the state machine and the red alert. _Cost if wrong: medium. A blocked key shows only in the logs until phase 14 adds the alert; acceptable because no build can load a key before phase 12._
- **R10.** Other exits restart after 5 s, 15 s and 45 s. A 4th exit within 10 minutes of the first counted one gives up with `NodeBlockReason.NIMBUS_CRASHED` and Retry. Every restart rescans the Nimbus ports. _Cost if wrong: low. The values are constants in one module._
- **R11.** A start that fails after geth started (geth not ready, or Nimbus not ready within `NIMBUS_READY_TIMEOUT_MS`) stops what started, in reverse order, and opens the gate with the error. _Cost if wrong: low._
- **R12.** 10a's integration test runs the pinned geth and Nimbus with the devnet chain config and **no peers** (no block production): start and stop order, readiness, port binding, keymanager token, clean stop, orphan stop. Exit 129 is tested with a fixture binary. A CI devnet that produces blocks is deferred (D6). _Cost if wrong: medium. Sync behaviour is proven only by the devnet run (Q1), not by CI._
- **R13.** Checkpoint sync is needed only for an empty Nimbus database. With a database, full mode starts without any gateway (P2P only). _Cost if wrong: low._
- **R14.** Nimbus cannot use the gateways directly: the app reaches them through its SPKI-pinned session, and Nimbus cannot pin. 10b runs a loopback proxy on `127.0.0.1` and an ephemeral port for the checkpoint only: GET only, a path allowlist, forwarded through the pinned session, closed once Nimbus is ready. Nimbus gets `--external-beacon-api-url=http://127.0.0.1:<port>`, and `--trusted-block-root` keeps the light-client verification. _Cost if wrong: medium. A second local listener exists during the first sync; it is loopback, GET-only and allowlisted (Q5)._
- **R15.** Off campus (empty database and fewer than two gateways answer), full mode does not start and shows the localized off-campus message (Task B3). No slow sync from genesis. Two gateways that answer with different checkpoints give the refusal `CHECKPOINT_MISMATCH`: "The CointMU servers returned different checkpoints. Full node mode was not started." _Cost if wrong: low. On campus with one gateway down, the user sees the off-campus text; a retry works once both answer._
- **R16.** 10c points Settings' data folder, its size and "Open data folder" to `<userData>/node` in full mode. The chain data move stays geth-only and does not move `node/` in phase 10 (D5). The 1.x deletion offer keeps the 1.x folder, which is the data it offers to delete. _Cost if wrong: medium. Users cannot move full-node data to another disk in phase 10._
- **R17.** The fork check uses the consensus fork schedule only: `<NAME>_FORK_EPOCH` in the pinned `config.yaml`, and `/eth/v1/config/fork_schedule` of the gateways mapped through `<NAME>_FORK_VERSION`. The value `18446744073709551615` (FAR_FUTURE_EPOCH) means "not scheduled". A scheduled fork name that is not in the `forks` of **both** pins refuses; an unparseable epoch or an unknown scheduled version refuses (fail closed). Execution-only forks in `genesis.json` are not checked. _Cost if wrong: medium. An execution-only fork (a BPO) unknown to the pinned geth would stall full nodes; such a fork needs a geth bump through the phase 8 workflow anyway._
- **R18.** Interim resource minimums until phase 19 measures real numbers: free disk on the `node/` volume ≥ 20 GiB and total RAM ≥ 7.5 GiB (`shortcut:` comment). The RAM floor is 7.5 GiB, not 8, because an "8 GB" laptop usually reports about 7.6–7.8 GiB (Q4). Below either, the full option is disabled with the reason. _Cost if wrong: medium. Too strict blocks small laptops; too loose lets a node fill a disk._
- **R19.** A failed light → full switch leaves the app in light mode and stores `light`. A full start at launch that fails runs light for that session, keeps `full` stored, and shows Retry. _Cost if wrong: low._
- **R20.** 10c also rewrites the existing unreachable-banner text, which names ZeroTier today: "Can't reach the CointMU servers. For now they are only reachable from the campus network. Connect to the campus Wi-Fi or a VPN, then try again, or switch to full node mode." _Cost if wrong: low. Copy only._

## Maintainer answers (2026-12-12)

- **Q1. Devnet P2P for outside nodes: yes.** The devnet published no P2P port (its geth ran with `--nodiscover --maxpeers=2`), so a laptop full node could not follow devnet 19129. A small CointMU-Node PR makes the devnet geth and Nimbus P2P ports reachable only from the internal network and the campus VPN subnet; the firewall source ranges live in the host's untracked `host.env`, never in the repo. It drops `--nodiscover` and raises `--maxpeers`. The devnet is not reset. The enode and the ENR go only into the private devnet docs and into the app's QA env file and repository variables, never into a tracked file. Until that PR is merged and deployed, 10a goes on with the no-peer CI proof (R12).
- **Q2. `BOOTNODE_ENR`: yes**, as in R3.
- **Q3. Measurements: not on the devnet host.** The host is memory-bound, so no extra geth or Nimbus starts there. The measurements run on test machines (Windows and Linux) with a copy of `userData`, against the devnet once Q1 is deployed. See Task A12 and "Devnet measurements".
- **Q4. Resource minimums: yes as interim values**, with total RAM compared against 7.5 GiB instead of 8 GiB (R18). The `shortcut:` comment and the phase 19 re-measure stay.
- **Q5. Loopback checkpoint proxy: yes**, as in R14.

## Review Focus

1. A Nimbus of ours is still alive at start (left by a crash): nothing is spawned and no key is loaded. Test: `fullStartup.test.ts` "does not spawn anything when the Nimbus orphan survives the kill".
2. Moving a key to `hold/` fails (Windows file lock, EACCES): Nimbus must not restart with the key. Test: `nimbusExit.test.ts` "does not restart Nimbus when a key cannot be moved to hold".
3. A port is taken between the scan and the spawn: Nimbus exits with a bind error, the exit counts as a crash, and the restart rescans. Test: `nimbusSupervision.test.ts` "rescans the ports before each restart".
4. The user quits while geth is ready and Nimbus is not yet: both stop, Nimbus first, and no orphan is left. Test: `fullStop.test.ts` "stops Nimbus before geth when quit arrives during startup".
5. A `jwt.hex` left empty or half-written by a crash is replaced, never passed on. Test: `nodeFiles.test.ts` "replaces a jwt.hex that is not 64 hex characters".

---

## PR 10a: geth PoS + Nimbus process lifecycle

Branch `feat/full-mode-lifecycle` from `MainPoS`, after the plan is ACC'd.

**File map (new unless noted):**

- `src/main/network/nodeMode.ts` and `src/main/store/settingRules.ts` (modify): `node.mode`.
- `src/main/node/fullModePreflight.ts`: chain config and bootnode refusals.
- `src/main/node/nodeFiles.ts`: chain config copy, `jwt.hex`, `keymanager.token`, Nimbus folders.
- `src/main/node/fullStartup.ts`, `src/main/node/fullStop.ts`: the order of the stack.
- `src/main/geth/process/gethArgs.ts` and `gethProcess.ts` (modify), `src/main/geth/process/gethGenesis.ts`.
- `src/main/nimbus/`: `nimbusArgs.ts`, `nimbusBootnodes.ts`, `nimbusProcess.ts`, `nimbusReadiness.ts`, `nimbusExit.ts`, `nimbusSupervision.ts`, `nimbusExit.fixtures.ts`.
- `src/main/geth/process/nodeStartup.ts` (modify: `spawnNimbus` step) and `orphanedGeth.ts` (modify: measured `NIMBUS_GRACEFUL_TIMEOUT_MS`).
- `src/bridge/types.ts` (modify): `NodeBlockReason.CHAIN_CONFIG_PENDING` and `NIMBUS_CRASHED`.
- `native/node-supervisor/` (modify): CTRL_C for Nimbus.
- `.github/workflows/windows-geth-check.yml` (modify): `windows-nimbus-check` and `linux-nimbus-check`.
- `.github/workflows/release.yml` (modify): the `BOOTNODE_ENR` gate.
- `src/renderer/src/locales/*/node.json` (modify): two block-reason strings.
- `docs/node-architecture-2.0.md` (modify): the 2.3 UNVERIFIED lines replaced with the results.

### Task A1: `node.mode` from the store

**Files:** modify `src/main/network/nodeMode.ts` and `src/main/store/settingRules.ts`; tests `nodeMode.test.ts` and `settingRules.test.ts`.

**Interfaces:** produces `loadNodeMode(store: AppStore): void` (called once at launch) and keeps `getNodeMode(): NodeMode`.

- [ ] **Step 1: Write the failing tests:** "is light when node.mode is unset", "is full when node.mode is full", "falls back to light for an invalid value" (`findInvalidSetting("node.mode", "fast")` returns `"node.mode"`).
- [ ] **Step 2: Run** `npx vitest run src/main/network/nodeMode.test.ts src/main/store/settingRules.test.ts`. Expected: FAIL, `loadNodeMode` is not exported.
- [ ] **Step 3: Implement** `"node.mode": { fallback: NodeMode.LIGHT, isValid: isNodeMode }` and `loadNodeMode`. Remove the `shortcut:` comment in `nodeMode.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(node-mode): read node.mode from the store at launch`.

### Task A2: Full-mode preflight (chain config pending, bootnodes)

**Files:** create `src/main/node/fullModePreflight.ts` and `src/main/nimbus/nimbusBootnodes.ts`; modify `src/bridge/types.ts`, `.github/workflows/release.yml` and `src/renderer/src/locales/*/node.json`.

**Interfaces:**

- Produces `parseBootEnrs(text: string): readonly string[]`: a YAML list of `enr:` records. An entry that is not `enr:` plus base64url throws `NetworkConfigError`.
- Produces `nimbusBootstrapEnrs(profile: NetworkProfile, buildValue: string | undefined): readonly string[]`.
- Produces `checkFullModePreflight(input: PreflightInput): NodeBlockReason | null`, with `PreflightInput = { profile: NetworkProfile; gethEnodes: readonly string[]; nimbusEnrs: readonly string[] }`.

- [ ] **Step 1: Write the failing tests:** "refuses CHAIN_CONFIG_PENDING when chainParams is null" (`MAINNET`), "refuses NO_BOOTNODES without geth enodes", "refuses NO_BOOTNODES without Nimbus ENRs", "passes on DEVNET with one enode and one ENR", "parseBootEnrs reads an empty file as no ENR", "parseBootEnrs throws on a line that is not an ENR".
- [ ] **Step 2: Run** `npx vitest run src/main/node src/main/nimbus`. Expected: FAIL.
- [ ] **Step 3: Implement** both modules. Add `CHAIN_CONFIG_PENDING` and `NIMBUS_CRASHED` to `NodeBlockReason`. Add the renderer strings in 7 locales: the R2 text, and for `NIMBUS_CRASHED` "The consensus client stopped several times. Full node mode is paused." with Retry. Add the step "Require BOOTNODE_ENR for 2.0" to `release.yml` next to the `BOOTNODE_ENODE` one, and pass `MAIN_VITE_BOOTNODE_ENR` to the build.
- [ ] **Step 4: Run** the tests and `npm run i18n:audit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(full-mode): refuse full mode without chain params or bootnodes`.

### Task A3: geth PoS arguments and genesis init

**Files:** modify `src/main/geth/process/gethArgs.ts` and `gethProcess.ts`; create `gethGenesis.ts`; tests `gethArgs.test.ts` and `gethGenesis.test.ts`.

**Interfaces:**

- Produces `buildGethPosArgs(opts: GethPosArgsOptions): string[]`, with `GethPosArgsOptions = { chainId: number; dataDir: string; p2pPort: number; httpPort: number | null; authRpcPort: number; jwtPath: string; ipcPath: string | null; maxPeers: unknown; verbosity: string }`. The bootnode arguments stay with `prepareBootnodeArgs`.
- Produces `ensureGethGenesis(opts: { binaryPath: string; dataDir: string; genesisPath: string; run: RunFile }): Promise<"initialized" | "existing">`. Throws `GethGenesisError` with the last stderr lines.

- [ ] **Step 1: Write the failing tests:** the arguments contain `--syncmode snap`, `--nat none`, `--authrpc.addr 127.0.0.1`, `--authrpc.jwtsecret <jwtPath>`, `--http.addr 127.0.0.1` and `--networkid 19129`; they never contain `0.0.0.0`; no `--http` when `httpPort` is null. Genesis: "runs geth init when chaindata is absent", "skips init when chaindata exists", "throws GethGenesisError with stderr when init exits non-zero".
- [ ] **Step 2: Run** `npx vitest run src/main/geth/process/gethArgs.test.ts src/main/geth/process/gethGenesis.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `spawnGethProcess` uses `buildGethPosArgs` with the active profile's `chainId` and the jwt path from Task A4. `run` is `execFile` with an argument array.
- [ ] **Step 4: Run** the tests plus `src/main/geth/process/gethProcess.*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(geth): run geth with PoS arguments and the pinned genesis`.

### Task A4: Node files

**Files:** create `src/main/node/nodeFiles.ts`; test `nodeFiles.test.ts`.

**Interfaces:** produces `prepareNodeFiles(root: string, profile: NetworkProfile): Promise<NodeFiles>`, with `NodeFiles = { networkDir: string; genesisJsonPath: string; jwtPath: string; keymanagerTokenPath: string; nimbusDataDir: string }`. Layout per doc 2.3; the chain config goes to `<root>/chain-config/<profile.id>/`.

- [ ] **Step 1: Write the failing tests:** "copies the profile files and verifies their sha256" (through `findChainConfigMismatches`), "throws ChainConfigMismatchError when a copied file differs", "creates jwt.hex once and keeps it on the next run", "replaces a jwt.hex that is not 64 hex characters", "creates nimbus, validators, secrets and hold as 0700 and the token as 0600" (POSIX only; the Windows ACLs are proven by Task A11's job).
- [ ] **Step 2: Run** `npx vitest run src/main/node/nodeFiles.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Random bytes from `node:crypto`; write a temp file and rename it. On Windows, set the user-only ACL with `icacls <dir> /inheritance:r /grant:r <user>:(OI)(CI)F` through `execFile`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(full-mode): prepare the node files and the pinned chain config`.

### Task A5: Nimbus arguments

**Files:** create `src/main/nimbus/nimbusArgs.ts`; test `nimbusArgs.test.ts`.

**Interfaces:** produces `buildNimbusArgs(opts: NimbusArgsOptions): string[]`, with `NimbusArgsOptions = { files: NodeFiles; authRpcPort: number; ports: NimbusPorts; bootstrapEnrs: readonly string[]; feeRecipient: string | null; checkpoint: { url: string; blockRoot: string } | null }`. `checkpoint` is always `null` in 10a; 10b fills it.

- [ ] **Step 1: Write the failing tests:** the arguments contain `--network=<networkDir>`, `--data-dir=<nimbusDataDir>`, `--el=http://127.0.0.1:<authRpcPort>`, `--jwt-secret=<jwtPath>`, `--tcp-port`, `--udp-port`, `--quic-port`, `--nat=none`, `--rest`, `--rest-address=127.0.0.1`, `--keymanager`, `--keymanager-address=127.0.0.1`, `--keymanager-token-file=<path>`, `--payload-builder=false`, and one `--bootstrap-node=<enr>` per ENR. The keymanager port differs from the REST port. "never passes --doppelganger-detection". No `--suggested-fee-recipient` when `feeRecipient` is null. No `--external-beacon-api-url` when `checkpoint` is null.
- [ ] **Step 2: Run** `npx vitest run src/main/nimbus/nimbusArgs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Task A11's job runs the real v26.11.2 binary with these arguments, so an option name it rejects fails that job.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(nimbus): build the Nimbus beacon node arguments`.

### Task A6: Nimbus process and readiness

**Files:** create `src/main/nimbus/nimbusProcess.ts` and `nimbusReadiness.ts`, with tests.

**Interfaces:**

- Produces `waitForNimbusHealth(opts: { url: string; timeoutMs: number; fetch: typeof fetch; sleep: (ms: number) => Promise<void> }): Promise<void>`. Ready on 200 or 206; a 503 or a refused connection retries every 1 000 ms; throws `NimbusNotReadyError` after `timeoutMs`.
- Produces `spawnNimbus(opts: NimbusSpawnOptions): Promise<NimbusHandle>`, with `NimbusHandle = { pid: number; exited: Promise<number | null>; stop: () => Promise<void> }`. It uses `resolveNodeLaunch("nimbus")`, `nodeLaunchCommand({ child: "nimbus", graceMs: NIMBUS_GRACEFUL_TIMEOUT_MS, ... })` and `writeNodePidFile("nimbus", ...)`, and logs to a `nimbus` log scope.
- `NIMBUS_READY_TIMEOUT_MS` starts at 120 000 and is set from Task A12's measurement.

- [ ] **Step 1: Write the failing tests:** "is ready on 200", "is ready on 206", "retries on 503", "retries on ECONNREFUSED", "throws NimbusNotReadyError after the timeout"; process: "writes nimbus.pid", "refuses to spawn when the binary sha256 check fails".
- [ ] **Step 2: Run** `npx vitest run src/main/nimbus`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(nimbus): spawn Nimbus and wait for its health endpoint`.

### Task A7: Nimbus exit handling

**Files:** create `src/main/nimbus/nimbusExit.ts`, `nimbusSupervision.ts` and `nimbusExit.fixtures.ts`, with tests.

**Interfaces:**

- Produces `decideNimbusExit(input: { code: number | null; isIntentional: boolean; hasKeys: boolean; exitTimesMs: readonly number[]; nowMs: number }): NimbusExitAction`, with `NimbusExitAction = { kind: "stopped" } | { kind: "hold-keys-and-restart" } | { kind: "restart"; delayMs: number } | { kind: "give-up" }`. Constants: `DOPPELGANGER_EXIT_CODE = 129`, `NIMBUS_MAX_RESTARTS = 3`, `NIMBUS_RESTART_WINDOW_MS = 600_000`, `NIMBUS_RESTART_DELAYS_MS = [5_000, 15_000, 45_000]`.
- Produces `moveValidatorKeysToHold(root: string, nowMs: number): Promise<readonly string[]>`: returns the pubkeys moved; each keystore moves together with its secret to `hold/<pubkey>-<nowMs>/`.
- Produces `superviseNimbus(deps: NimbusSupervisionDeps): void`. It rescans the ports (`resolveNimbusPorts`) before each restart and sets `validator.keyStates[pubkey] = "blocked"` for each moved key.
- Fixtures: a fake key layout (`validators/0x<pubkey>/keystore.json`, `secrets/0x<pubkey>`) and a fake Nimbus executable that exits with a given code (a node script; a `.cmd` on Windows).

- [ ] **Step 1: Write the failing tests:** "129 with a key holds the key and restarts without it", "129 without a key restarts with backoff", "other exits restart after 5, 15 and 45 seconds", "gives up on the 4th exit within 10 minutes", "an exit after the window starts a new count", "an intentional stop is not restarted", "does not restart Nimbus when a key cannot be moved to hold", "rescans the ports before each restart", "marks each moved key blocked".
- [ ] **Step 2: Run** `npx vitest run src/main/nimbus`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(nimbus): hold keys on exit 129 and restart other exits with backoff`.

### Task A8: Full startup order

**Files:** create `src/main/node/fullStartup.ts`; modify `src/main/geth/process/nodeStartup.ts` and `src/main/app/index.ts`; test `fullStartup.test.ts`.

**Interfaces:**

- `NodeStartupSteps` gains `spawnNimbus: () => Promise<void>`; the light steps pass a no-op.
- Produces `fullStartupSteps(deps: FullStartupDeps): NodeStartupSteps`. `stopOrphan` is `stopNodeOrphans` and fails closed (R7). `prepareIpc` runs the Task A2 preflight, `ensureNodeBinary` for geth and Nimbus, `prepareNodeFiles`, `resolveGethPorts`, `resolveNimbusPorts` and `ensureGethGenesis`. `spawn` starts geth, waits for its IPC readiness, then runs the R8 guard. `spawnNimbus` is Tasks A6 and A7.

- [ ] **Step 1: Write the failing tests** with fakes that record the calls: "runs orphans, prepare, geth, geth ready, guard, Nimbus, Nimbus ready, then opens the gate", "does not spawn anything when the Nimbus orphan survives the kill", "does not spawn Nimbus when geth is not ready, and stops geth", "stops geth when Nimbus is not ready in time", "moves keys to hold before Nimbus when validators is not empty", "opens the gate when the preflight refuses, and reports the block reason".
- [ ] **Step 2: Run** `npx vitest run src/main/node/fullStartup.test.ts src/main/network/lightSession.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `app/index.ts` picks `fullStartupSteps` or `lightStartupSteps` from `getNodeMode()`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(full-mode): start geth and Nimbus in the doc 2.3 order`.

### Task A9: Stop order

**Files:** create `src/main/node/fullStop.ts`; modify the quit path in `src/main/app/index.ts`; test `fullStop.test.ts`.

**Interfaces:** produces `stopFullNode(deps: { nimbus: NimbusHandle | null; stopGeth: () => Promise<void> }): Promise<void>`. Nimbus first (interrupt, `NIMBUS_GRACEFUL_TIMEOUT_MS`, kill); geth only after Nimbus has exited.

- [ ] **Step 1: Write the failing tests:** "stops Nimbus before geth", "kills Nimbus after its grace period and then stops geth", "stops Nimbus before geth when quit arrives during startup", "stops only geth when Nimbus never started".
- [ ] **Step 2: Run** `npx vitest run src/main/node/fullStop.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(full-mode): stop Nimbus before geth with grace periods`.

### Task A10: Windows: CTRL_C for Nimbus

Phase 9 read in the Nimbus source that its graceful handler is installed with `signal(SIGINT)`, which on Windows receives CTRL_C only. Task A11 proves it; this task fixes the supervisor.

**Files:** modify `native/node-supervisor/main_windows.go`, `console_windows.go` and `args.go`; tests `args_test.go` and `console_test.go`.

**Interfaces:** `--child nimbus` sends `CTRL_C_EVENT`; `--child geth` keeps `CTRL_BREAK_EVENT`. `interrupt <pid>` takes an optional `--child` with the same mapping (default `geth`). Before it creates the child, the supervisor calls `SetConsoleCtrlHandler(NULL, FALSE)`, so the child does not inherit "ignore CTRL_C" (the reason the header comment gives for CTRL_BREAK).

- [ ] **Step 1: Write the failing Go tests:** "nimbus maps to ctrlCEvent", "geth maps to ctrlBreakEvent", "interrupt parses --child nimbus", "interrupt defaults to geth".
- [ ] **Step 2: Run** `cd native/node-supervisor && go test ./... && GOOS=windows go vet ./...`. Expected: FAIL.
- [ ] **Step 3: Implement**, and update the header comment.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `fix(node-supervisor): stop Nimbus with CTRL_C on Windows`.

### Task A11: CI evidence on Windows and Linux

**Files:** modify `.github/workflows/windows-geth-check.yml`; create `src/main/nimbus/nimbusShutdown.e2e.test.ts` (skipped unless `NIMBUS_E2E=1`, like the geth e2e test).

The jobs install the pinned geth and Nimbus the app's way, run them with the devnet chain config and no peers (R12), and check:

- Nimbus accepts every argument of Task A5 and the data-dir permissions of Task A4, the Windows ACL included.
- `GET /eth/v1/node/health` answers 200 or 206. The start time is recorded.
- Only the P2P ports listen on non-loopback addresses (`ss -ltnup` on Linux; `Get-NetTCPConnection` and `Get-NetUDPEndpoint` on Windows).
- The keymanager answers 401 without the token and 200 with it.
- Stop: geth logs "Got interrupt" and "Blockchain stopped" (the phase 9 evidence). Nimbus logs its graceful-shutdown line and exits within its grace period.
- **Control on Windows:** the same Nimbus, run on its own console and stopped with CTRL_BREAK (`interrupt <pid>` without `--child nimbus`), does **not** log the graceful line. The pair of results is the evidence for doc 2.3.
- Orphan stop: the test's parent is killed while the stack runs; the next start's `stopNodeOrphans` stops Nimbus first, then geth.

- [ ] **Step 1: Read the graceful-shutdown log line** in the Nimbus v26.11.2 source and put it in the test as a constant with the source link.
- [ ] **Step 2: Write the e2e test** with the checks above. Run `NIMBUS_E2E=1 npx vitest run src/main/nimbus/nimbusShutdown.e2e.test.ts` on Linux. Expected: FAIL before Tasks A5 to A10 are wired, PASS after.
- [ ] **Step 3: Add the jobs** `windows-nimbus-check` and `linux-nimbus-check`, and push. Expected: both green.
- [ ] **Step 4: Commit** `test(full-mode): prove clean Nimbus and geth stops on Windows and Linux`.

### Task A12: Devnet measurements and doc 2.3

The method and the rules are in "Devnet measurements" below.

This task waits for the Q1 devnet change to be deployed. If the rest of 10a is ready first, the PR stays open with this task pending and the `shortcut:` comment in place; the maintainers decide whether to wait or to merge 10a and land this task in its own PR.

- [ ] **Step 1: Measure** the stop and start times on the Windows and Linux test machines, as described in "Devnet measurements".
- [ ] **Step 2: Set** `NIMBUS_GRACEFUL_TIMEOUT_MS` to the largest measured stop time × 2, rounded up to the next 5 000 ms and never below 15 000. Set `NIMBUS_READY_TIMEOUT_MS` the same way from the start times. Remove the `shortcut:` comment in `orphanedGeth.ts`, and update `orphanedGeth.test.ts` and the supervisor exit-margin test if they pin the old value.
- [ ] **Step 3: Replace** the UNVERIFIED lines of doc 2.3 (Nimbus grace period, CTRL_BREAK) with the measured values, the method and the Task A11 evidence. No address or host name.
- [ ] **Step 4: Run** every gate of the Global Constraints, then commit `docs(node): record the measured Nimbus grace period`.

---

## PR 10b: checkpoint sync, resources, fork schedule

Branch `feat/full-mode-checkpoint` from `MainPoS`, after 10a is merged.

**File map (new unless noted):** `src/main/node/checkpoint.ts`, `checkpointProxy.ts`, `fullModeResources.ts` and `forkSchedule.ts`; modify `fullModePreflight.ts`, `fullStartup.ts`, `nimbusArgs.ts`, `src/bridge/types.ts`, `src/renderer/src/locales/*/node.json` and doc 2.4.

### Task B1: Agreed checkpoint from two gateways

**Interfaces:**

- Produces `readAgreedCheckpoint(pair: CheckedPair | null): Promise<CheckpointResult>`, with `CheckpointResult = { kind: "agreed"; epoch: number; blockRoot: string; gateway: RoutedEndpoint } | { kind: "too-few-gateways" } | { kind: "mismatch" }`. It reuses `checkedPair` and the comparison of `compareFinalityCheckpoints` (phase 5). Different epochs are read again once, then give `mismatch`.
- Produces `isNimbusDbEmpty(dataDir: string): Promise<boolean>`. The database file name comes from the 10a CI run and is pinned in a constant.

- [ ] Tests, RED first: "agrees when both return the same epoch and root", "is mismatch for the same epoch and different roots", "reads again once when the epochs differ", "is too-few-gateways with one gateway", "is too-few-gateways when the second does not answer", "an empty data dir is empty", "a dir with the database is not empty". Implement, GREEN, commit `feat(full-mode): read an agreed finalized checkpoint from two gateways`.

### Task B2: Loopback checkpoint proxy and the Nimbus checkpoint arguments

**Interfaces:** produces `startCheckpointProxy(opts: { fetch: typeof fetch; allowedPaths: readonly RegExp[] }): Promise<{ url: string; close: () => Promise<void> }>` on `127.0.0.1` and an ephemeral port (R14). `CHECKPOINT_PATHS` is the allowlist: Step 1 derives it from the v26.11.2 trusted-sync code, and the devnet run (Task B6) confirms it. `buildNimbusArgs` adds `--external-beacon-api-url=<proxy url>` and `--trusted-block-root=<root>` when `checkpoint` is set.

- [ ] Tests, RED first: "answers 405 to a non-GET", "answers 403 to a path outside the allowlist", "forwards an allowed GET through the given fetch with its status and body", "listens on 127.0.0.1 only", "is closed after Nimbus is ready"; arguments: "adds the checkpoint options only with a checkpoint". Implement, GREEN, commit `feat(full-mode): checkpoint-sync Nimbus through a loopback proxy`.

### Task B3: Off-campus and mismatch refusals

New `NodeBlockReason.OFF_CAMPUS_NO_GATEWAY` and `CHECKPOINT_MISMATCH` (R15). Full mode does not start.

- Copy (en): "Full node mode needs the CointMU servers once to start. Connect to the campus Wi-Fi or a VPN, then try again."
- Copy (id): "Mode full node perlu terhubung ke server CointMU satu kali untuk memulai. Hubungkan perangkat Anda ke Wi-Fi kampus atau VPN, lalu coba lagi."
- The other 5 locales are translated in the PR. No ZeroTier, no address.

- [ ] Tests, RED first: "refuses OFF_CAMPUS_NO_GATEWAY on an empty database with too few gateways", "starts without a checkpoint when the database is not empty and no gateway answers", "refuses CHECKPOINT_MISMATCH on a mismatch"; i18n: "the off-campus text names no ZeroTier and no address in any locale", "id uses Anda". Implement, GREEN, commit `feat(full-mode): refuse full mode off campus on an empty database`.

### Task B4: Free disk and RAM

**Interfaces:** produces `checkFullModeResources(opts: { nodeRoot: string; statfs: typeof statfs; totalMemBytes: number }): Promise<ResourceCheck>`, with `ResourceCheck = { isEnough: boolean; freeDiskBytes: number; totalRamBytes: number; shortfall: readonly ("disk" | "ram")[] }`. Constants `MIN_FREE_DISK_BYTES = 20 * 1024 ** 3` and `MIN_TOTAL_RAM_BYTES = 7.5 * 1024 ** 3` (R18, `shortcut:` until phase 19). It measures the closest existing parent folder, as `chainDataCopy.ts` does. The renderer reads it through `node:getFullModeAvailability` (used by 10c).

- [ ] Tests, RED first: "is enough at exactly the minimums", "accepts an 8 GB laptop that reports 7.6 GiB", "reports disk below the minimum", "reports RAM below the minimum", "measures the closest existing folder when node/ does not exist yet". Implement, GREEN, commit `feat(full-mode): check free disk and RAM before full mode`.

### Task B5: Fork-schedule refusal

**Interfaces:**

- Produces `findUnsupportedForks(opts: { configYaml: string; pins: NodePins; gatewaySchedule: readonly ForkScheduleEntry[] | null }): readonly UnsupportedFork[]`, with `UnsupportedFork = { name: string; epoch: number }` (R17).
- Produces `forkActivationTimeMs(params: ChainParams, epoch: number, slotsPerEpoch: number): number`. `slotsPerEpoch` is 32 for `PRESET_BASE: 'mainnet'` and 8 for `'minimal'`; any other preset refuses.
- Refusal text per doc 6: "This version of CointMU can't run a full node past the {fork} upgrade at epoch {N} (about {date}). Update CointMU to use full node mode."

- [ ] Tests, RED first: "the pinned devnet config passes (GLOAS, HEZE and EIP8483 at FAR_FUTURE_EPOCH)", "a scheduled GLOAS passes", "a scheduled HEZE refuses with its epoch", "an unknown scheduled fork name refuses", "an unparseable epoch refuses", "a gateway schedule with an unknown version refuses", "a missing gateway schedule falls back to the pinned config", "a fork missing from only one client's pins refuses", "the activation time uses the profile's slot duration". Implement, GREEN, commit `feat(full-mode): refuse full mode when a scheduled fork is not supported`.

### Task B6: Devnet run and doc 2.4

After Q1's devnet change: a fresh `userData` copy on a test machine checkpoint-syncs from the devnet gateways. Record the time to Nimbus ready and to synced, confirm `CHECKPOINT_PATHS`, then replace the "Phase 10 decides" paragraph of doc 2.4 with the off-campus ruling and the results. Commit `docs(node): record the checkpoint sync decision and run`.

---

## PR 10c: Node mode switch and the banner button

Branch `feat/full-mode-switch` from `MainPoS`, after 10b is merged.

**File map:** modify `src/main/network/nodeMode.ts` (live mode and change event), `src/main/network/endpointSelector.ts` (local source), `src/main/ipc/nodeIpc.ts`, `src/main/ipc/appIpc.ts` (R16), `src/bridge/types.ts`, `src/renderer/src/widgets/settings-panels/ui/network-settings.component.tsx`, `node-mode-panels.component.tsx`, `src/renderer/src/features/gateway-status/ui/gateway-banner.component.tsx`, and the locales `settings.json` and `node.json`.

### Task C1: Live mode switch in main

**Interfaces:** produces `switchNodeMode(target: NodeMode, deps: SwitchDeps): Promise<SwitchResult>`, with `SwitchResult = { ok: true } | { ok: false; reason: NodeBlockReason | "NEEDS_CONFIRMATION" | "DOWNLOAD_DECLINED" }`; IPC `node:setMode` and event `node:modeChanged`.

- Light → full: the preflights (Tasks A2, B3, B4, B5), the download with the size prompt (doc 2.2 step 1), then the stack starts in the background.
- Full → light: `NEEDS_CONFIRMATION` while a validator runs (keys in `validators/` and Nimbus up). Then reads move to the gateways at once and the stack stops in the background.
- Any failure leaves light mode and stores `light`. A launch-time failure runs light for the session, keeps `full` stored and shows Retry (R19).

- [ ] Tests, RED first: "light to full starts the stack and keeps reads on the gateways", "a failed start leaves light mode and stores light", "full to light asks for confirmation when a validator runs", "full to light without a validator switches at once and stops the stack in the background", "a declined download stays in light mode", "a launch-time failure keeps full stored and runs light". Implement, GREEN, commit `feat(node-mode): switch between light and full while the app runs`.

### Task C2: Local node as the preferred source

**Interfaces:** produces `isLocalNodeCaughtUp(input: { gethSyncing: boolean; nimbusSyncing: boolean; localHeadSlot: number; gatewayHeadSlot: number }): boolean`: true only when neither client syncs and the local head is at most `LOCAL_HEAD_MAX_LAG_SLOTS = 2` slots behind. The `EndpointSelector` adds the local geth and the local Nimbus REST as preferred endpoints once caught up, and drops them when they fall behind or stop. The pre-send cross-check (phase 5) stays on.

- [ ] Tests, RED first: "caught up at a lag of 2 slots", "not caught up at 3", "not caught up while geth syncs", "not caught up while Nimbus syncs"; selector: "prefers the local node once caught up", "falls back to the gateways when the local node stops". Implement, GREEN, commit `feat(network): prefer the local node once it has caught up`.

### Task C3: Settings → Network → Node mode

A choice "Light (default)" or "Full node" in `network-settings.component.tsx`. "Full node" is disabled with the reason from `node:getFullModeAvailability` (disk, RAM, fork, chain config pending, no bootnodes). The full → light confirmation: "Your validator goes offline while the full node is off. It misses its duties and loses a little stake; it is not slashed." In full mode, Settings' data folder, its size and "Open data folder" show `<userData>/node` (R16). 7 locales.

- [ ] Tests (jsdom root), RED first: "shows Light selected by default", "disables Full with the disk reason", "asks for confirmation before leaving full with a validator", "shows the node folder in full mode"; i18n: "the confirmation never says the validator signs nothing". Implement, GREEN, commit `feat(settings): add the node mode setting`.

### Task C4: "Full node mode" button in the gateway banner

Shown only in the unreachable case (doc 1.4, first row), next to Retry. It runs the light → full flow of Task C1. Off campus on an empty database, the result is the Task B3 message. The banner text changes per R20.

- [ ] Tests, RED first: "shows Full node mode when no gateway ever answered", "hides it when gateways answered earlier in this run", "hides it in full mode", "shows the off-campus message when the switch is refused"; i18n: "no locale names ZeroTier in the banner". Implement, GREEN, commit `feat(gateway-status): offer full node mode in the unreachable banner`.

### Task C5: End to end on the devnet

After Q1: light → full → light on a `userData` copy, with the timings and screenshots in the PR. Then close #200 by hand.

---

## Devnet measurements (10a, Task A12)

**Rules:**

- Start no geth, Nimbus or other process on the devnet host: it is memory-bound (Q3). The devnet is reached only over its published endpoints and, after Q1, its P2P ports.
- Do not reset the devnet.
- Use a copy of `userData` and of the datadir, never the maintainers' own.
- Run no validator keys in this PR.
- Make no transactions on chain 1912.
- No internal addresses in code, commits or PR text. The enode and the ENR stay in the QA env file and the repository variables.

**Method (after the Q1 devnet change is deployed):** on a Windows test machine and a Linux test machine on the campus network, run a build of the 10a branch in full mode on devnet 19129 with a copy of `userData`. The build gets the devnet enode and ENR from the QA env file. 10a has no checkpoint sync, so the first run syncs Nimbus from genesis over P2P; the measurements use that database.

Measure, 10 runs each and on each machine:

1. Nimbus stop time (interrupt to exit): with a fresh database, after one hour following the head, and during backfill.
2. Nimbus start time with an existing database: spawn to `/eth/v1/node/health` 200 or 206.
3. geth: spawn to IPC ready, and interrupt to "Blockchain stopped".

The results go into doc 2.3 and the PR body as numbers only.

## Deferred items

- **D1.** The fork countdown banner and tray notice for a running full node or validator, and the `mandatory-update` feed item: phase 17.
- **D2.** The pre-start liveness guard, the full key state machine and the red `blocked` alert: phase 14.
- **D3.** Fee recipient per key through the keymanager: phase 12.
- **D4.** "Delete full node data" (doc 2.6) and the corrupt-database quarantine offer for Nimbus (doc 2.3): a follow-up issue, if the maintainers want one after the ACC.
- **D5.** A chain data move that moves `node/` (never `validators/`, `secrets/` or `hold/`): a follow-up issue (R16).
- **D6.** A CI devnet that produces blocks, for sync and a forced exit 129: phase 14 or 19.
- **D7.** User-added Nimbus bootnodes in Settings: a follow-up if needed.
- **D8.** The real CointMU disk and RAM minimums: phase 19.
- **D9.** The real 1912 chain config: the merge rehearsal (CointMU-Node).
- **D10.** Gatekeeper behaviour of the downloaded binaries on macOS: phase 19.
- **D11.** R13 assumes the local Nimbus database is within the weak-subjectivity period. An older database needs a fresh checkpoint sync, and phase 10 does not detect that.
- **D12.** Task A12 on Windows with a real run (a real chain, real disk, Defender): phase 19, on #208's checklist. For phase 10 the CI evidence stands (`windows-nimbus-check`: CTRL_C clean stop in 0.46 s, CTRL_BREAK crashes, ACL correct). `NIMBUS_READY_TIMEOUT_MS` stays 120 000 until then.
- **D13.** The devnet run reached no synced head: the local Nimbus kept no peer that serves blocks (doc 2.4). **Closed (2026-12-17)** after the devnet fix (CointMU-Node: the devnet Lighthouse publishes its P2P port and custodies every data column) and the new build bootnode list. Linux test machine, `userData` copy, no keys, no transactions: B6 empty node folder to synced 3 min 5 s, preferred source at 3 min 7 s; A12 stops during backfill Nimbus 0.31-0.40 s and geth 0.06-0.26 s, after 2 h 24 min following the head Nimbus 0.31 s and geth 0.13 s, Nimbus first every time; C5/C2 the local node joins once synced and leaves at the first check after a freeze or a sleep, and at once on a switch to light. Numbers in doc 2.3 and 2.4. Left for chain 1912, not phase 10: one serving beacon peer gives slow comebacks (doc 2.4).
