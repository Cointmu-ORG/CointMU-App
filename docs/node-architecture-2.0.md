# CointMU App 2.0: node architecture

Status: **draft for maintainer review**. No code is written until the maintainers approve this
document and answer the open decisions in [section 8](#8-open-decisions-for-the-maintainers).

Branch: `docs/node-architecture-2.0`, PR into `MainPoS`. The version stays at 1.10.0.

## 0. Decisions already made, and how to read this document

The maintainers decided:

- **Hybrid node.** Light mode is the default: the app talks to the JSON-RPC and beacon APIs of the
  6 CointMU servers and syncs nothing. Full node mode is optional: geth, a Lighthouse beacon node
  and a Lighthouse validator client are bundled in the app. Solo validators need full node mode.
- **Solo validator ships in 2.0** (not 2.1), together with delegation.

Conventions:

- `[Sn]` cites a source listed in [section 9](#9-sources). Every version, binary and client
  feature claim has one.
- **UNVERIFIED** marks a claim that no source here proves yet, together with how to check it.
- **Recommendation** marks a choice this document proposes. **Nx** points to the open decision
  that settles it.
- Names of code refer to `MainPoS` at `2b4ebd6` (the merge of #185).
- This repository is public, so the document names no internal host or address. "The devnet
  host" is the one the README's devnet section points at.

### Findings that change the plan

Two platform gaps came out of checking the official downloads. They are the most important input
for the maintainers:

1. **Lighthouse ships no Windows binary since v8.0.1.** The v8.0.0 release notes say: "This will
   be the last Lighthouse release supporting Windows" [S5]. The v8.3.3 book says Lighthouse "does
   not officially support Windows platform" [S6], Windows CI jobs were removed (#8362, in the
   v8.1.0 notes [S8]), and a Windows crash issue is still open (#6467 [S8]). Building it in our CI
   is possible in principle, but we would run a validator on a build that upstream no longer
   tests. See [2.1](#21-bundle-versions-and-platform-matrix) and **N1**.
2. **geth publishes no macOS build after 1.15.6.** The official download store has
   `geth-darwin-arm64` up to 1.15.6 only [S3], and the downloads page says "Mac users should get
   their builds from Homebrew or compile themselves" [S2]. The fix is the #167 pattern: build the
   tagged release in CI and pin its sha256. See **N2**.

## 1. Network profiles and light mode

### 1.1 From devnet mode to network profiles

Today `src/main/devnet/` holds a dev-only mode (#180): `resolveDevnetConfig` reads
`MAIN_VITE_DEVNET*`, a packaged app ignores it, `checkDevnetChain` refuses any chain but 19129,
and `nodeHttpUrl` routes RPC to the devnet. 2.0 generalizes this into **network profiles**.

A profile is a constant, compiled into the app, in a new `src/main/network/` folder (the devnet
folder's config and chain check move there; the beacon client moves to `src/main/beacon/`):

| Field                                  | mainnet                                                                             | devnet                                                    |
| -------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `id`                                   | `mainnet`                                                                           | `devnet`                                                  |
| `chainId`                              | 1912                                                                                | 19129                                                     |
| `endpoints[]` (`rpcUrl`, `beaconUrl`)  | 6 entries, **placeholders** until the servers exist                                 | 1 entry, the devnet host's RPC and read-only beacon proxy |
| `tlsPins[]` per endpoint               | SPKI pins, like `TELEMETRY_PINS` (**N4**)                                           | none (plain HTTP on the LAN)                              |
| `genesisValidatorsRoot`                | from the 1912 PoS genesis (**N12**)                                                 | from the devnet genesis                                   |
| `depositContract` (`address`, `block`) | from the 1912 PoS genesis (**N12**)                                                 | from the devnet genesis                                   |
| `consensusConfigDir`                   | bundled `config.yaml`, `genesis.ssz`, boot ENRs for Lighthouse `--testnet-dir` [S9] | same, for the devnet                                      |
| `executionBootnodes[]`                 | enodes of the servers                                                               | none (isolated devnet)                                    |
| `stakingPoolRegistry`                  | `null` until deployed                                                               | the devnet fixture, or `null`                             |
| `userDataSuffix`                       | none                                                                                | `-devnet` (keeps `DEVNET_USER_DATA_SUFFIX`)               |

Rules:

- **Packaged builds contain official profiles only**, with no custom URLs, no URL setting and no
  environment override. A custom RPC URL is the classic phishing vector (a fake node can show
  fake balances and fake token lists); without the setting there is nothing to talk a user into.
- Which profiles a packaged build contains is **N3**. Recommendation: public releases contain
  `mainnet` only; an internal QA build flag adds `devnet`.
- In an unpackaged run (`npm run dev`), `MAIN_VITE_DEVNET=1` keeps working and may still override
  the devnet endpoints, as #180 does today. `resolveDevnetConfig`'s rule that `isPackaged` wins
  stays, with its tests.
- Each profile keeps its own userData folder, so wallets, validator keys, slashing databases and
  caches of different chains never mix. Switching profile restarts the app.
- Signing always uses the profile's `chainId` (EIP-155 replay protection), never a chain ID that
  a server reports. A lying server can then refuse or misreport, but it cannot make the user sign
  for another chain.

### 1.2 Endpoint selection, health check and failover

A new main-process `EndpointSelector` owns "which server do we talk to". `nodeHttpUrl` and the
beacon client ask it instead of reading a fixed URL. The renderer never sees a URL: every call
keeps going renderer → IPC → main → server, as `callGethHttp` does now, so the renderer CSP does
not change.

Health probe, per endpoint, all with `PROBE_TIMEOUT_MS = 3_000`:

| Check            | Call                                  | Healthy when                                                     |
| ---------------- | ------------------------------------- | ---------------------------------------------------------------- |
| Chain            | `eth_chainId`                         | equals `profile.chainId`                                         |
| Execution sync   | `eth_syncing`, `eth_blockNumber`      | not syncing; head no more than 8 blocks behind the best endpoint |
| Beacon chain     | `GET /eth/v1/beacon/genesis`          | `genesis_validators_root` equals the profile's                   |
| Beacon sync      | `GET /eth/v1/node/syncing`            | `is_syncing` false, `is_optimistic` false                        |
| Deposit contract | `GET /eth/v1/config/deposit_contract` | chain ID and address equal the profile's                         |

The beacon checks use endpoints the devnet proxy already allows (GET is open there).

Selection and failover:

1. At start, probe every endpoint in parallel and pick the healthy one with the lowest latency.
2. Keep it (sticky) until a call fails, times out, or a probe finds it unhealthy. Then move to the
   next healthy one and re-run the chain check on it **before** the first call goes out. This is
   the "chain ID check on every connect".
3. A failed endpoint backs off (30 s, doubling, capped at 5 min) before it is probed again.
4. Re-probe all endpoints every 60 s in the background. Probes are cheap reads.
5. Execution and beacon calls fail over separately, but both must come from servers that passed
   the chain checks.

Timeouts (named constants, values to confirm in Phase 1):

| Constant               | Value  | Note                                  |
| ---------------------- | ------ | ------------------------------------- |
| `PROBE_TIMEOUT_MS`     | 3 000  | health probe                          |
| `RPC_READ_TIMEOUT_MS`  | 10 000 | today's `GETH_IPC_DEFAULT_TIMEOUT_MS` |
| `BEACON_TIMEOUT_MS`    | 10 000 | already in `beaconClient.ts`          |
| `BROADCAST_TIMEOUT_MS` | 15 000 | `eth_sendRawTransaction`              |
| `PROBE_INTERVAL_MS`    | 60 000 |                                       |

### 1.3 Optional cross-check between two servers

Setting "Check data with a second server" (default: **N5**). When on:

- Every probe round compares the **finalized** execution block hash
  (`eth_getBlockByNumber("finalized")`) and the beacon finalized checkpoint
  (`/eth/v1/beacon/states/head/finality_checkpoints`) of the selected server with one other
  healthy server. Finalized data must agree; head data may differ by a block or two, so it is not
  compared.
- Before a send, the nonce and balance from a second server are compared with the first.
- A signed transaction is broadcast to two servers. A raw transaction is idempotent, so this only
  protects against one server dropping it.
- A mismatch marks the selected server unhealthy, switches, and shows a warning with both values.
  It never blocks the user from reading.

What it does not protect against: all servers lying together. Only full node mode removes that
trust.

### 1.4 When every server is down

- A full-width banner: "Can't reach the CointMU network. Balances below are from {time}."
- Balances and history stay visible, greyed, with the time they were last read.
- Send, deposit, stake and every other write are disabled, with the reason on the button.
- "Retry now" re-runs the probe at once; the background backoff keeps going.
- If full node mode is available on this platform, the banner offers it.
- The app never falls back to an unofficial endpoint.

**N4** asks whether the 6 servers are reachable from the public internet. The announcement feed is
reachable only inside the campus network today (pinned telemetry session); if the RPC servers are
the same, light mode does not work off-campus, and this banner becomes the normal state there.

### 1.5 What changes from the 1.x node lifecycle

Rows are the **pending node decision** rows of #185 (sections A, B, C, D and E of its body).

| #185 row                                                                                                      | Light mode (default)                                                                                                       | Full node mode                                                                                                    |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| D: bundled geth **1.10.26** (`resources/bin/*`, mac build)                                                    | Not started.                                                                                                               | **Replaced** by geth 1.17.11 [S1]. 1.10.26 predates Shanghai and cannot run PoS.                                  |
| D: Windows supervisor (`native/geth-supervisor`)                                                              | Not started.                                                                                                               | **Kept** for geth. It already runs any child via `run -- <binary> args`; see [2.2](#22-process-lifecycle).        |
| D: orphan stop (`orphanedGeth.ts`, `orphanReadiness.ts`, stop-wait overlay)                                   | Still runs once at start, to stop a 1.x geth left by an older version.                                                     | **Generalized** to three PID files and command-line matchers.                                                     |
| D: ports (`ports.ts`: HTTP, authrpc, P2P)                                                                     | No ports opened.                                                                                                           | **Extended** with beacon P2P/QUIC, beacon HTTP and (if **N11**) validator HTTP.                                   |
| D: startup gate (`nodeStartup.ts`, `STARTUP_DONE`, `IS_STARTING`)                                             | Gate opens after the first endpoint probe.                                                                                 | Steps extended: stop orphans, prepare config and JWT, spawn geth, spawn beacon, then the validator separately.    |
| D: genesis init (`gethInit.ts`, `genesis.ts`, `resources/genesis.json`, ethash)                               | **Deleted.** Light mode needs no genesis.                                                                                  | **Replaced** by the 1912 PoS genesis and Lighthouse config from the profile (**N12**).                            |
| D: process, IPC endpoint, watcher, readiness, binary copy, `windowsShutdown.*`, AppImage check                | Not used.                                                                                                                  | **Kept** for geth; the readiness and watcher get beacon and validator variants.                                   |
| D: recovery (`gethRecovery.ts`, `chaindataQuarantine.ts`, `recoveryPathGuard.ts`, stall watchdog, classifier) | Not used. **The keystore guard in `recoveryPathGuard.ts` stays** (a 1.x geth datadir can hold a `keystore/`).              | **Kept** for geth; new rules for beacon and validator crashes ([2.2](#22-process-lifecycle)).                     |
| D: chain data move, copy, resync                                                                              | Hidden.                                                                                                                    | **Kept**, covering the beacon datadir too. Never the validator dir: see [3.3](#33-safety-against-slashing).       |
| D: bootnodes and network settings (max peers, port, sync mode, discovery)                                     | Hidden.                                                                                                                    | **Kept**, with sync mode fixed to snap (the CL drives the sync after the merge).                                  |
| D: geth telemetry (`gethReporting.ts`)                                                                        | Reports endpoint failures instead (no URLs, which are public anyway).                                                      | **Kept**, plus beacon and validator crash classes. Never a key, a pubkey or a path with a user name.              |
| A12: quit confirmation                                                                                        | **Deleted** (nothing to protect).                                                                                          | **Replaced**: confirm while syncing, and always while a validator runs ([3.6](#36-keeping-the-validator-online)). |
| A17: peer watchdog (`geth/recovery/peerWatchdog.ts`)                                                          | Not used.                                                                                                                  | **Kept** for geth; the beacon reports peers itself (`/eth/v1/node/peer_count`).                                   |
| A18 and C: `mining.lowPriority`                                                                               | Copied to **`node.lowPriority`** in the store migration, before the `mining` section is deleted (#185 C).                  | Applied to geth and the beacon. The validator always runs at normal priority, so duties are not late.             |
| B3: `features/node-status`                                                                                    | Shows the selected server, its health and the last probe.                                                                  | Shows local geth and beacon sync, peers and the validator state.                                                  |
| B4: sidebar Staking hidden outside devnet                                                                     | **Shown** once the mainnet profile has real beacon endpoints. Beacon IPC is registered for every profile, not only devnet. | Same.                                                                                                             |
| B6: dashboard staking tiles                                                                                   | Filled from the server beacon API.                                                                                         | Filled from the local beacon node.                                                                                |
| B21: explorer supply estimate                                                                                 | Restored from the beacon API (sum of balances) plus the execution supply, or left out (**N13**).                           | Same, from the local node.                                                                                        |
| D: ethash DAG files                                                                                           | Unchanged: the 1.x cleanup offer stays (#185 decision 3).                                                                  | Same.                                                                                                             |
| E: README "Build geth 1.10.26 for Apple Silicon"                                                              | **Replaced** by the 1.17.11 build steps ([2.1](#21-bundle-versions-and-platform-matrix)).                                  | Same.                                                                                                             |
| new: 1.x chain data (`chainDataRoot`)                                                                         | Offered for deletion, like the DAG files: shown only while it exists, never automatic, with a confirmation (**N18**).      | Not reused: the PoS geth needs a fresh datadir.                                                                   |

Two light-mode load problems that are not in #185:

- The explorer index (`blockIndexer.ts`) backfills toward genesis, `BATCH_BLOCKS = 100` at a time.
  Run by every client against 6 servers, that is a full chain download per user. Light mode should
  index only a recent window (for example 7 days) (**N13**).
- The token scanner reads logs in `LOG_BATCH_BLOCKS = 5_000` ranges over history. Same concern;
  same cap.

## 2. Full node mode

### 2.1 Bundle: versions and platform matrix

Latest stable releases on 2026-12-06:

- **geth v1.17.11**, released 2026-12-03 [S1]. The devnet runs the same version.
- **Lighthouse v8.3.3**, released 2026-11-09 [S4]. v8.4.0-rc.1 (2026-12-02) is a pre-release and
  is not used. The devnet runs v8.3.3.

Official binaries, checked on 2026-12-06. Each archive's signature was verified with `gpg` against
the publisher's key: geth Linux Builder `FDE5 A1A0 44FA 13D2 F7AD A019 A61A 1356 9BA2 8146`, geth
Windows Builder `C4B3 2BB1 F603 4241 A9E6 50A1 9417 309E D2A6 7EAC` (key IDs as listed on the
downloads page [S2]), and Sigma Prime `15E6 6D94 1F69 7E28 F493 81F4 2641 6DC3 F306 74B0` (as
listed in the release notes [S4]). The binaries were hashed, not run.

| Platform    | geth 1.17.11                                                                                                                                                                                                                       | Lighthouse 8.3.3 (platforms [S7])                                                                                                                                                                                                              |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux x64   | Official [S3]. `geth-linux-amd64-1.17.11-8f1cb155.tar.gz` sha256 `47e139a3c1f5920fe334edc1b0001d373918ab65dbb8a019adc349c6072025ab`; `geth` sha256 `0abd10aa1ade75ef4caab7a18cfd2a5b3cdc8ba2ef2acdba5a3bf749ffb406a2` (64 MB).     | Official [S4]. `lighthouse-v8.3.3-x86_64-unknown-linux-gnu.tar.gz` sha256 `951eec412c675e71193541270d15e470f4bd55e6b5d0e8f9f23a4d264b906d6b`; `lighthouse` sha256 `eb3ed7ad91762d86609b393372eebb57c95e8e76a389105ce5431a9217dae5b5` (101 MB). |
| Windows x64 | Official [S3]. `geth-windows-amd64-1.17.11-8f1cb155.zip` sha256 `bfe129ff2047f9a0086a98bc689cc14e61562d8b2a4e370059aa30392e125187`; `geth.exe` sha256 `74200074afe84afae1e37e8b6b74e3a38713564bde184da14e59a2622f18e36b` (126 MB). | **None.** Last Windows binary: v8.0.0 (2025-11-04) [S5]. See **N1**.                                                                                                                                                                           |
| macOS arm64 | **None.** Latest official darwin build is 1.15.6 [S3]; the downloads page points Mac users to Homebrew or a source build [S2]. Homebrew's `ethereum` formula is at 1.17.11 with arm64 bottles [S28]. See **N2**.                   | Official [S4]. `lighthouse-v8.3.3-aarch64-apple-darwin.tar.gz` sha256 `371abe4f8f5c381924df7afa2a8e40522034398cbe68af9779e4c2316092ee46`; `lighthouse` sha256 `28f904ea940b9420e67850c20a71b20fec826dde9030bacce1d4a602a1b775db` (84 MB).      |

How the bundle is built and checked (Phase 5):

- `scripts/node-binaries/fetch.mjs` downloads each official archive, verifies the PGP signature
  with the fingerprints above (keys committed in the repo, not fetched from a keyserver at build
  time), checks the archive and binary sha256 against `scripts/node-binaries/pins.json`, and
  fails on any difference. No version float: a new version is a PR that changes `pins.json`.
- **macOS geth (recommended for N2):** build `v1.17.11` in the release job's macOS runner, the
  way `scripts/mac-geth/build.sh` builds 1.10.26 today (#167): pinned commit, pinned Go,
  pinned Xcode, expected sha256, and two runners must produce the same bytes. Its check script
  (`scripts/mac-geth/check-app.sh`) changes from "init the 1912 ethash genesis" to "`geth version`
  reports 1.17.11 and the pinned commit". Go and Xcode pins for 1.17.11 are **UNVERIFIED** until
  the first CI build.
- The app checks the sha256 of each bundled binary before every spawn, as a guard against a
  tampered install (`gethBinaryCopy.ts` already copies geth out of the AppImage; the check goes
  there).

Size: full node mode adds about 165 MB (Linux) to 210 MB (macOS) of uncompressed binaries, paid by
every user even in light mode. **N19** asks whether to bundle them or download them on first use
with the same pins.

Windows options for **N1**:

| Option                                                                | Effect                                                                                                | Risk                                                                                                                                     |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| A. **Windows: light mode and delegation only in 2.0** (recommended)   | Full node and solo validator on Linux and macOS. Windows users stake through pools.                   | Windows users cannot solo-validate in 2.0.                                                                                               |
| B. Build Lighthouse for Windows in our CI                             | Same feature set on all three platforms.                                                              | Upstream removed Windows CI and docs [S8], a Windows crash issue is open [S8]; a validator would run an untested build. Not recommended. |
| C. Ship Lighthouse v8.0.0 on Windows                                  | Official binary.                                                                                      | A year old; it will not follow future forks. Not acceptable for a validator.                                                             |
| D. One consensus client with official binaries on all three platforms | Nimbus v26.11.2 [S26] and Prysm v7.3.3 [S27] publish Linux x64, Windows x64 and macOS arm64 binaries. | Reverses the Lighthouse decision; the devnet and all flags in this document change; needs its own review.                                |
| E. Windows uses a second client, other platforms Lighthouse           | All platforms.                                                                                        | Two consensus clients to integrate, test and update. Highest cost.                                                                       |

### 2.2 Process lifecycle

Three processes, each with its own datadir under `<userData>/node/`:

```text
<userData>/node/
  geth/          geth --datadir
  beacon/        lighthouse bn --datadir
  validator/     lighthouse vc --datadir (keystores, slashing_protection.sqlite)
  jwt.hex        32 random bytes, hex, mode 0600, created once
  geth.pid  beacon.pid  validator.pid
```

Arguments (flags from the v1.17.11 source [S17] and the v8.3.3 CLI reference [S9][S10]):

- geth: `--datadir`, `--networkid <chainId>`, `--syncmode snap`, `--http --http.addr 127.0.0.1
--http.port <scanned>`, `--authrpc.addr 127.0.0.1 --authrpc.port <scanned> --authrpc.jwtsecret
<jwt.hex>`, `--ipcpath <existing ipcPath.ts>`, `--port <scanned P2P>`, `--bootnodes <profile>`.
  The HTTP method allowlist (`security/rpcMethodPolicy.ts`) stays in front of it.
- beacon: `lighthouse bn --testnet-dir <profile config> --datadir --execution-endpoint
http://127.0.0.1:<authrpc> --execution-jwt <jwt.hex> --checkpoint-sync-url <server>
--wss-checkpoint <root:epoch> --http --http-address 127.0.0.1 --http-port <scanned> --port
<scanned>` (QUIC takes port + 1 by default [S9]).
- validator: `lighthouse vc --testnet-dir --datadir --beacon-nodes http://127.0.0.1:<bn http>
--suggested-fee-recipient <wallet address> --enable-doppelganger-protection` (**N17**, **N10**).

The engine API and both HTTP APIs bind to 127.0.0.1 only. Only the two P2P ports listen on all
addresses. Lighthouse's own defaults are 9000 for P2P and 5062 for the validator HTTP API [S9]
[S10]; every port goes through `ports.ts`' scan (the 8551 collision it already handles applies to
9000 and 5052 too).

**Start order** (runs after the window and IPC handlers exist, as `runNodeStartup` does today):

1. Stop orphans, **validator first**, then beacon, then geth. A validator orphan must be gone
   before anything else happens ([3.3](#33-safety-against-slashing)).
2. Prepare: config dir from the profile, `jwt.hex`, scanned ports.
3. Spawn geth. Ready when its IPC endpoint answers (`gethReadiness.ts`).
4. Spawn beacon. Ready when `GET /eth/v1/node/health` answers 200 or 206.
5. Open the startup gate (UI stops showing "starting").
6. Validator: only if the user has an active validator here, only after the beacon reports
   `is_syncing: false` and `is_optimistic: false`, and only after the guard checks in
   [3.3](#33-safety-against-slashing) pass.

**Stop order** is the reverse: validator, beacon, geth. Each gets SIGINT (CTRL_BREAK through the
supervisor on Windows), a grace period, then a kill. geth keeps `GETH_GRACEFUL_TIMEOUT_MS =
15_000`. The beacon and validator grace periods are **UNVERIFIED**; Phase 6 measures them on the
devnet and sets them with a margin.

**Crashes:**

- geth: today's recovery path (classifier, quarantine, stall watchdog, keystore guard).
- beacon: restart with backoff, at most 3 times in 10 minutes, then an error state with "Retry".
  A corrupt database gets the same quarantine-then-resync offer geth has.
- validator: restart with the same backoff, **except** when it stopped because doppelganger
  protection found the key live elsewhere. Then it never restarts by itself; the app shows a red,
  blocking alert ([3.3](#33-safety-against-slashing)).

**Orphans:** `orphanedGeth.ts` becomes one module with three PID files. `isOwnGethCommandLine`
becomes a matcher per binary (`geth`, `lighthouse bn`, `lighthouse vc`) whose `--datadir` lies
in our node root. The rest (readiness wait, SIGINT, kill after the grace period) stays.

**Windows supervisor:** `native/geth-supervisor` already wraps any executable (`run --grace-ms
--ready-wait-ms -- <binary> args`), but its readiness logic reads geth's log. It is only needed
for the processes that run on Windows, which is geth alone under N1 option A. Under options B, D
or E it gets a per-child readiness rule and is renamed `node-supervisor`.

**Startup gate:** `NodeStartupSteps` gets `spawnBeacon`; the validator keeps its own state
machine (`stopped → waiting-for-sync → guard-checks → doppelganger → active`, plus `blocked`)
so a slow sync never holds the gate.

### 2.3 Checkpoint sync, resources, laptops

**Checkpoint sync.** The beacon starts from a recent finalized state of a CointMU server
(`--checkpoint-sync-url`) and backfills older blocks afterwards [S14]. The book asks users to
cross-check the loaded checkpoint against a trusted source [S14]. The app does that for them:
before starting the beacon it reads the finalized checkpoint from **two** servers, requires them
to agree, and passes it as `--wss-checkpoint <block_root>:<epoch>` [S9] so the beacon refuses a
different chain. geth then syncs from P2P, driven by the beacon.

The servers' beacon front must allow the state download (`/eth/v2/debug/beacon/states/finalized`).
The devnet proxy allows every GET, so it does; mainnet servers need it plus a rate limit (**N13**).

**Resources.** Lighthouse recommends, for Ethereum mainnet with an execution client, a quad-core
CPU, 32 GB RAM, a 2 TB SSD and 100/20 Mb/s [S6]. Those numbers come from Ethereum's state and
validator set and do **not** carry over to CointMU, whose chain is much smaller. Real CointMU
numbers are **UNVERIFIED**: Phase 7 measures disk, RAM and bandwidth of a full node plus one
validator on the devnet for 7 days, and the release sets the minimums from that with a margin.
The app checks free disk and RAM before it offers full node mode.

**Laptops that sleep.** A sleeping laptop is an offline validator:

- Missed attestations cost about what they would have earned. Offline is **not** slashable.
- If the whole chain stops finalizing for more than `MIN_EPOCHS_TO_INACTIVITY_PENALTY = 4` epochs,
  offline validators lose stake faster (inactivity leak) [S25].
- After waking, the beacon catches up and the validator resumes. Doppelganger protection does not
  run again after a sleep, only when the validator process starts [S12].
- Sleep cannot be fully prevented: Electron's `prevent-app-suspension` blocker keeps the system
  from idle sleep but does not stop a closed lid or a user's "Sleep" [S29] (per-platform behavior
  **UNVERIFIED**, checked in Phase 11).

### 2.4 Switching between light and full while the app runs

Setting: Settings → Network → Node mode, stored as `node.mode` (`light` default, `full`).

- **Light → full:** start the stack in the background. Reads keep going to the servers. The local
  node joins the `EndpointSelector` as a preferred candidate once geth reports `eth_syncing:
false`, the beacon reports not syncing, and the local head is within 2 slots of the servers.
  Then reads switch to 127.0.0.1 without a restart. Progress shows on the node-status card.
- **Full → light:** if a validator runs, the app warns that the validator will go offline and asks
  for confirmation. Then reads switch to the servers at once, and the stack stops in the
  background in stop order. Data stays on disk; "Delete full node data" is a separate action with
  a size and a confirmation, and it never deletes the `validator/` folder.
- Switching never needs a restart, and a failure while switching leaves the app in light mode.

## 3. Solo validator

### 3.1 Keys

**Recommendation (N7): a separate validator mnemonic,** 24 words, generated by the app. Keys come
from it by EIP-2333 derivation on the EIP-2334 path `m/12381/3600/i/0/0` [S18][S19] and are stored
as EIP-2335 keystores [S20].

Why not derive from the wallet mnemonic:

- **Slashing.** The wallet mnemonic is meant to be typed into several places: this app, the mobile
  app, the browser extension, the CLI, other wallets. Every place that holds it could derive and
  run the same validator key, and two signers with one key is the one thing that gets a validator
  slashed. A validator mnemonic that exists only on paper and in this app cannot leak that way.
- **No mnemonic.** Wallets imported from a private key have no mnemonic to derive from.
- **Moving machines** should mean moving validator keys, never exporting the wallet secret.
- **What a lost validator mnemonic costs:** with 0x01 or 0x02 credentials that point at the wallet
  address, the funds always go to the wallet, and the wallet can exit the validator from the
  execution layer (EIP-7002 [S22][S15]). Losing the validator mnemonic loses the signing key, not
  the stake.

The cost is a second backup. The UI says why.

**Generation, in the main process only** (the renderer never sees validator secrets):

1. Mnemonic from 32 bytes of `crypto.randomBytes` with ethers' `Mnemonic.fromEntropy` (ethers is
   already a dependency) [S30].
2. `lighthouse validator-manager create --testnet-dir <profile> --stdin-inputs --count 1
--first-index <i> --eth1-withdrawal-address <wallet> --suggested-fee-recipient <wallet>
--output-path <temp dir, 0700>` [S11]. The mnemonic goes in over stdin, never into a file or
   an argument. It writes `validators.json` (keystore and password) and `deposits.json` [S11].
   With `--compounding` it uses 0x02 credentials instead [S11] (**N6**).
3. The keystore is imported into the validator client, and the temp dir is deleted.
4. The mnemonic is shown once, the user confirms 3 random words, and it is wiped from memory.

**Keystore password.** The validator must restart unattended (auto-start on login, crash restart),
so its keystore password must be readable without the user. Lighthouse keeps it in its
`validator_definitions.yml` or secrets dir [S10]. **N8**: protect it with Electron `safeStorage`
where the OS offers a keychain (and fall back to a 0600 file, saying so), or ask for a password at
every start (no unattended restarts).

**Backup screen:** the mnemonic (once), "Export slashing protection" ([3.3](#33-safety-against-slashing)),
and the plain message that the mnemonic alone can rebuild the keys.

**Import existing keys:** EIP-2335 keystore files plus their password, and an EIP-3076 slashing
protection file [S21][S13]. Without the file, the user must confirm that the key has not signed
anywhere for at least the last 2 epochs, and the guard checks in [3.3](#33-safety-against-slashing)
still run.

### 3.2 Deposit

**Amount:** exactly 32 CMU (`MIN_ACTIVATION_BALANCE` = 32 000 000 000 gwei [S25]). Top-ups are
out of scope for 2.0.

**Contract:** the profile's deposit contract address. Before every deposit the app checks it
against `/eth/v1/config/deposit_contract` of two servers (or the local beacon) and refuses on any
difference. Since EIP-6110 [S24] the consensus layer takes deposits from execution blocks as
requests, so the deposit shows as pending soon after the transaction is included.

**Withdrawal credentials (N6). Recommendation: 0x01 pointing at the user's wallet address.**

- 0x01: everything above 32 CMU is swept to the wallet automatically. That matches the "earned"
  numbers #181/#183/#184 show, and needs no extra transaction to get rewards out.
- 0x02 (EIP-7251 [S23]): rewards compound into the stake (effective balance up to 2048), but
  rewards leave only through EIP-7002 partial-withdrawal requests [S22], which need a fee and more
  UI. The switch from 0x01 to 0x02 is possible later and one-way; 0x02 cannot go back to 0x01
  without an exit and a new deposit [S16].
- The devnet has both kinds (validators 60–63 are 0x02), so the status UI already handles both.

**Checks before sending.** The deposit contract checks only the deposit data root; the BLS
signature is checked later by the consensus layer, and a deposit for a new key with a bad
signature is skipped ("Verify the deposit signature (proof of possession) which is not checked by
the deposit contract" [S25]). The 32 CMU would be gone. So the app checks, in the main process:

1. `pubkey` equals the keystore's public key.
2. `withdrawal_credentials` equals `0x01 ‖ 11 zero bytes ‖ wallet address` (or 0x02 the same way).
3. `amount` is 32 000 000 000 gwei.
4. `fork_version` equals the profile's genesis fork version.
5. `deposit_message_root` and `deposit_data_root` recomputed (SSZ `hash_tree_root`, about 60 lines
   of sha256 with spec test vectors) equal the file's.
6. The BLS signature verifies over the deposit domain (**N9**: needs a BLS12-381 library).
7. The pubkey is not already on chain (`/eth/v1/beacon/states/head/validators?id=<pubkey>`). A
   deposit for an existing key only adds balance, and its withdrawal credentials are ignored
   [S25]: the app refuses it in 2.0.

**Warning, before signing:** one screen that says the deposit is irreversible; the 32 CMU are
locked until the validator exits and is withdrawn; the validator must stay online or it loses CMU;
and running the same key twice gets it slashed. The user types the amount to confirm. The
transaction goes through the existing wallet signing and approval path, with the decoded fields
shown.

### 3.3 Safety against slashing

- **Doppelganger protection on by default** (`--enable-doppelganger-protection` [S10]). The
  validator stays silent for 2–3 epochs after each start and shuts down if it sees its key live
  on the network [S12]. With 32-slot epochs that is about 12–20 min on 12 s slots [S12]; CointMU's
  slot time is **N12**. **N10**: recommendation is no toggle in 2.0.
- **Slashing protection database.** Lighthouse keeps it in the validator dir and imports and
  exports the EIP-3076 interchange format (`lighthouse account validator slashing-protection
import|export` [S13]). The app exports it on "Move validator", and requires it on import. The
  validator dir is never moved, copied or deleted by chain-data actions.
- **Hard guard: one key never runs in two places from this app.**
  1. The app already holds a single-instance lock (`app.requestSingleInstanceLock` in
     `app/index.ts`), so one install runs at most one validator client.
  2. Before spawning the validator, the orphan step must have **confirmed** that no older
     validator process of ours is alive. If it cannot confirm, the validator does not start.
  3. A liveness pre-check: the app asks the beacon API (servers, or local) for
     `POST /eth/v1/validator/liveness/{epoch}` for the last 2 epochs. If the key was live while our
     validator was stopped, the app blocks with "This validator is running somewhere else". The
     devnet proxy already allows this call, and #183 uses it.
  4. Each key has a state in the store: `active-here`, `moved-out`, `exited`. "Move validator"
     stops the validator, exports keystore and slashing data, and sets `moved-out`. A `moved-out`
     key is never loaded again in this install until it is re-imported with a newer slashing file.
  5. Doppelganger protection is the last line.
- The UI shows the validator state at all times in the node-status card and the tray icon, and a
  `blocked` state is red and needs the user's action.

### 3.4 Voluntary exit and withdrawal

- **Exit, primary path:** consensus-layer voluntary exit, signed by the validator key
  (`lighthouse account validator exit` [S15]). No fee. The CLI itself warns "THIS IS AN
  IRREVERSIBLE OPERATION" [S15]; the app shows the same warning and asks the user to type the
  validator index.
- **Exit, fallback:** if the validator keys are lost, an execution-layer exit from the wallet
  (EIP-7002 [S22]). It needs Prague's withdrawal-request system contract on the chain; the devnet
  runs every fork up to Fulu from genesis, and 1912 PoS must too (**N12**).
- A validator can exit only after `SHARD_COMMITTEE_PERIOD = 256` epochs of activity, and the funds
  become withdrawable `MIN_VALIDATOR_WITHDRAWABILITY_DELAY = 256` epochs after the exit epoch
  [S25]. The UI states both with times computed from the profile's slot time.
- **Withdrawal** is automatic: the sweep pays the balance to the withdrawal address. No
  transaction.
- **Status** reuses the #181/#183 validator card and liveness row: pending → active → exiting →
  exited → withdrawable → withdrawn, plus slashed. "Your validator" gets a badge so it is not
  mixed up with tracked validators.

### 3.5 Penalties when offline

Shown before the deposit and on the validator card:

- Offline: loses about what it would have earned per epoch; not slashable.
- Chain not finalizing for more than 4 epochs: offline validators lose more (inactivity leak)
  [S25].
- Slashing happens only for signing two conflicting messages. That is why the guards in
  [3.3](#33-safety-against-slashing) exist.
- When the balance falls to the ejection balance, the validator is exited by the protocol. The
  CointMU value is read from the beacon spec at runtime.

### 3.6 Keeping the validator online

- **Tray / background:** while a validator is active, closing the window hides it to the tray
  (`app/tray.ts`). The tray icon shows the validator state.
- **Auto-start on login:** `app/loginItem.ts` already supports Windows and macOS for packaged
  builds. Linux has none today; Phase 11 adds an XDG autostart entry (**N16**). Turning on a
  validator offers auto-start.
- **Sleep:** while the validator is active, `powerSaveBlocker.start('prevent-app-suspension')`.
  On `powerMonitor` `suspend` the app records the time; on `resume` it shows how long the
  validator was offline [S29].
- **Quit:** the A12 confirmation becomes "Quitting stops your validator. It will miss duties until
  you open CointMU again." Quit from the tray asks the same.
- **Updates:** an app update restarts the validator, and doppelganger protection makes that cost
  2–3 epochs. The update prompt says so.

## 4. Delegation

Stays a mock until the pool contracts are implemented and deployed.

- **Integration point:** the `StakingPoolService` interface in
  `src/renderer/src/entities/staking-pool/api/staking-pool.service.ts`. The UI talks only to it.
  `staking-pool.instance.ts` is the single line that picks the implementation; today it is
  `MockStakingPoolService`.
- **Shape source:** `staking-pool.types.ts` mirrors the delegator-facing part of `IStakingPool`
  and `IStakingPoolRegistry` from Cointmu-ORG/CointMU-Contracts PR #1 (`c55b27f`).
- **When contracts ship:**
  1. Add `@cointmu/contracts-abi` at an exact version. The package is **UNVERIFIED**: the
     maintainers must first create the `cointmu` npm org and publish it.
  2. A `ContractStakingPoolService` implements the interface with ethers `Contract` over the ABI.
     Reads go through the main-process RPC path, so they use the `EndpointSelector` in light mode
     and the local geth in full mode. Writes are signed by the wallet through the existing
     approval path.
  3. The registry address comes from `profile.stakingPoolRegistry`; `null` keeps the mock (devnet)
     or hides delegation (mainnet).
  4. A test checks that every ABI function the TS types mirror exists with the same inputs and
     outputs, so a new ABI version that breaks the shape fails CI.
- Solo and delegated positions share the staking view; the validator card is solo, the pool cards
  are delegation.

## 5. Updates

Full nodes and validators must update their clients before each hard fork; a client that does not
know the fork stops following the chain, and its validator goes offline. Separate auto-update of
the node clients was deferred, so the clients ship only inside app releases: **an app update is a
client update**.

Proposed minimum:

1. **Fork-schedule check, no network trust beyond the beacon API.** Each app release records, per
   profile, the last fork epoch its bundled Lighthouse config knows. The app reads
   `/eth/v1/config/fork_schedule` from the servers (or the local beacon). If the schedule has a fork
   the bundled config does not know, the app shows "Update required before epoch N (≈ date)",
   non-dismissable in full mode, and a tray notification. Lighthouse's behavior with an unknown
   future fork is **UNVERIFIED**; this check does not depend on it.
2. **Signed feed notice.** A new item type in the signed announcement feed (verified with
   `verifySignedFeed`): `mandatory-update` with `minAppVersion`, `profile` and `deadline`. The
   banner links only to the fixed release page (`isAllowedReleasePageUrl`), never to a URL from
   the feed.
3. The normal updater (`app/updater.ts`) delivers the release. macOS builds that are not
   notarized stay notify-only.
4. The app never stops a validator because of an update notice. It warns, loudly.

Risks:

- The feed is reachable only where the pinned telemetry server is reachable; off that network
  users see only check 1.
- A stolen feed key could show false "update now" notices. Because the notice links only to the
  fixed release page and triggers nothing, the worst case is noise.
- Users who ignore the notice go offline at the fork and lose rewards.
- A release with a broken client reaches every full node at once. Mitigation: devnet soak of every
  release candidate ([6.2](#62-test-plan)) and a staged rollout through `allowPrerelease`.

## 6. Security

### 6.1 Threat model

| Asset or surface    | Threat                                                                       | Mitigation                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wallet mnemonic     | Leaks into validator tooling                                                 | Separate validator mnemonic (N7). Validator code paths never receive the wallet secret; they get the wallet **address** only.                                                           |
| Validator mnemonic  | Stored or logged                                                             | Shown once; passed to Lighthouse over stdin only; never written; telemetry redaction gains a BLS key and mnemonic pattern test.                                                         |
| Validator keystores | Read by another local user or malware                                        | EIP-2335 encryption; validator dir 0700; password per N8.                                                                                                                               |
| Double signing      | Same key in two places                                                       | [3.3](#33-safety-against-slashing): single instance, confirmed orphan stop, liveness pre-check, key state, doppelganger.                                                                |
| Deposit             | Wrong contract, wrong credentials, bad signature, phishing calldata          | Profile constant cross-checked with two servers; checks 1–7 in [3.2](#32-deposit); decoded fields in the approval view.                                                                 |
| Renderer            | XSS reaches node control or keys                                             | Unchanged `sandbox`, `contextIsolation`, no node integration. Validator and node IPC take only enum commands and validated ids; no path, URL or argument goes from renderer to a spawn. |
| IPC                 | A compromised renderer asks main to exit a validator or send a deposit       | Exit and deposit need a main-process confirmation dialog (not a renderer modal) plus the wallet approval.                                                                               |
| Localhost ports     | Other local processes or web pages call the engine, beacon or validator APIs | Bind 127.0.0.1 only; engine API needs the JWT (0600); validator HTTP (if N11) needs its token; beacon HTTP has no `--http-allow-origin`, so browsers' CORS blocks web pages.            |
| Light-mode servers  | Fake data, censorship, chain swap                                            | Fixed profiles; chain, genesis root and deposit contract checks; signing with the profile chain ID; optional cross-check; TLS pins (N4).                                                |
| Checkpoint sync     | A server serves a fake finalized state                                       | Two servers must agree; `--wss-checkpoint`.                                                                                                                                             |
| Bundled binaries    | Tampered download or install                                                 | PGP + sha256 at build; mac geth reproducible across two runners; sha256 check before each spawn; code signing as today.                                                                 |
| Update channel      | Malicious update or fake notice                                              | electron-updater signature checks as today; notices link only to the fixed release page.                                                                                                |
| Telemetry           | Leaks pubkeys, paths, addresses                                              | Existing sanitizer; new tests for BLS pubkeys and validator indices.                                                                                                                    |

### 6.2 Test plan

**Unit (vitest, every PR):** profile resolution (packaged ignores env), endpoint selector (health
rules, failover, backoff, chain check before first call), cross-check mismatch, store migration
`mining.lowPriority` → `node.lowPriority` on the 1.6.18, 1.7.1 and 1.10.0 fixtures with wallet
keys deep-equal, process argument builders, PID matchers per binary, validator state machine,
deposit checks 1–7 against spec test vectors and against a deposit made with a wrong fork version,
wrong credentials and a bad signature, key state transitions, fork-schedule check.

**Integration (CI, Linux):** spawn the pinned geth and Lighthouse on a throwaway local devnet in CI
(no devnet host): start order, stop order, crash restart, orphan stop of each process, JWT and
port binding (assert nothing listens on non-loopback except the P2P ports).

**End to end on the devnet host (read-only for the host; the app is the only writer, through
normal transactions):**

- Light mode against the devnet profile; then kill the endpoint and check the all-down UI.
- Full mode: checkpoint sync from the devnet beacon, switch light ↔ full without a restart.
- Validator: new mnemonic, deposit of 32 CMU from a funded test wallet, activation, attesting,
  doppelganger on restart, liveness block with the key running in a second VC, move-out and
  import, exit, withdrawal.
- 7-day soak of one validator for the resource numbers in [2.3](#23-checkpoint-sync-resources-laptops).

**Per platform:** Linux (AppImage and deb), macOS arm64 (signed, notarized build if available),
Windows x64 (light mode and delegation; full mode only if N1 is not option A). Sleep and resume,
login auto-start, quit confirmation, tray, on each.

## 7. Implementation phases

Small PRs into `MainPoS`, in order. Estimates are engineer-days including tests and review fixes.

| #   | PR                                                                                                                          | Depends on                      | Estimate |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------- |
| 0   | This design doc                                                                                                             | –                               | done     |
| 1   | `network/` profiles: move devnet config and chain check, profile type, packaged-build rule                                  | 0, N3, N12 (fields only)        | 2–3      |
| 2   | `EndpointSelector`: probes, failover, backoff, chain check on connect, all-down UI                                          | 1                               | 3–4      |
| 3   | Light mode default: no geth at start, genesis init deleted, `node.lowPriority` migration, A12, explorer and token scan caps | 2, N13, N18                     | 3–4      |
| 4   | Beacon for every profile: beacon IPC outside devnet, staking view and dashboard tiles from servers                          | 2                               | 2        |
| 5   | Cross-check setting and two-server broadcast                                                                                | 2, N5                           | 2        |
| 6   | Binary pipeline: pins, PGP and sha256 fetch script, mac geth 1.17.11 CI build, spawn-time hash check                        | 0, N1, N2, N19                  | 3–5      |
| 7   | Process manager: three PID files, matchers, orphan stop order, port scan, supervisor change if needed                       | 6                               | 3–4      |
| 8   | Full mode: geth PoS args, JWT, beacon with checkpoint sync and `--wss-checkpoint`, readiness, start/stop, light ↔ full      | 7, N12, N13                     | 5–7      |
| 9   | Validator keys: mnemonic, `validator-manager create`, keystore storage, backup and import UI                                | 8, N7, N8, N11                  | 4–5      |
| 10  | Deposit: checks 1–7, SSZ roots, BLS verify, warning, approval view                                                          | 9, N6, N9                       | 3–4      |
| 11  | Validator lifecycle and guards: state machine, doppelganger, liveness pre-check, key states, move-out                       | 9, N10                          | 4–5      |
| 12  | Online keeping: tray, Linux autostart, power blocker, sleep report, quit text                                               | 11, N16                         | 2–3      |
| 13  | Exit and withdrawal flow, "your validator" status on the #181/#183 card                                                     | 11                              | 2–3      |
| 14  | Update notices: fork-schedule check, `mandatory-update` feed item (with a CointMU-Bot PR for the publisher)                 | 4, N15                          | 2–3      |
| 15  | Delegation: `ContractStakingPoolService` and ABI shape test                                                                 | contracts deployed, npm package | 3–4      |
| 16  | E2E on the devnet per platform, 7-day soak, release checklist and README                                                    | 1–14                            | 4–6      |

Total without 15: about 45–60 engineer-days. 1–5 (light mode) can ship and be tested before any
full-node work; 6–8 can run in parallel with 4–5.

## 8. Open decisions for the maintainers

- **N1. Windows full node and solo validator.** Lighthouse has no Windows binary since v8.0.1.
  Options A–E in [2.1](#21-bundle-versions-and-platform-matrix). Recommendation: **A** (Windows:
  light mode and delegation in 2.0).
- **N2. macOS geth source.** Build v1.17.11 in CI from the tag with a pinned sha256 (recommended,
  the #167 pattern), or repackage Homebrew's bottle.
- **N3. Profiles in packaged builds.** Recommendation: public releases mainnet only; devnet in
  internal QA builds.
- **N4. Server transport.** Are the 6 servers reachable from the public internet? Domain with a
  public certificate, or IPs with self-signed certificates and SPKI pins like the telemetry
  server? Without public reachability light mode works only on campus.
- **N5. Cross-check default.** On or off? Recommendation: on for sends (nonce/balance, two-server
  broadcast), on for the finalized check.
- **N6. Withdrawal credentials.** 0x01 (recommended) or 0x02, and whether to offer 0x02 as an
  advanced choice.
- **N7. Validator mnemonic.** Separate (recommended) or derived from the wallet mnemonic.
- **N8. Keystore password.** `safeStorage` with a 0600-file fallback (recommended), plain 0600 file,
  or a password at every start.
- **N9. BLS signature check of the deposit.** Add `@noble/curves` as an explicit dependency (it
  has BLS12-381; ethers already pulls a version of it) to verify the signature, or skip check 6
  and rely on Lighthouse having produced the data. Recommendation: add it; a bad signature loses
  32 CMU.
- **N10. Doppelganger protection toggle.** Always on (recommended) or an advanced toggle.
- **N11. Validator HTTP API.** Enable it on 127.0.0.1 with its token so the app manages keys
  through the keymanager API and `validator-manager import`, or manage keys only with the client
  stopped through CLI commands.
- **N12. 1912 PoS chain parameters.** Who provides and signs off the consensus config
  (`config.yaml`, `genesis.ssz`, boot ENRs), genesis validators root, deposit contract address and
  block, slot time, fork schedule (including Prague for EIP-7002 exits), execution bootnodes.
  Proposal: CointMU-Node owns them, and the app bundles a copy pinned by sha256.
- **N13. Server load.** Do mainnet servers expose the finalized-state download for checkpoint
  sync, with what rate limit? Do light clients cap explorer indexing and token scans to a recent
  window (recommended: 7 days), and does the supply figure come back?
- **N14. Validators per install.** One (recommended for 2.0) or several.
- **N15. Update policy.** Fork-schedule check plus `mandatory-update` feed item (recommended),
  and confirm that the app never stops a validator on its own for an update.
- **N16. Linux auto-start and UPnP.** Add an XDG autostart entry on Linux (recommended); keep
  Lighthouse's UPnP on or pass `--disable-upnp`.
- **N17. Fee recipient and builders.** Fee recipient = the wallet address (recommended); no
  external block builders in 2.0.
- **N18. 1.x chain data.** Offer deletion like the DAG files (recommended), or leave it.
- **N19. Bundle or download.** Ship geth and Lighthouse in every installer (+165–210 MB), or
  download on first use of full mode with the same pins (smaller installer, needs reachability
  at that moment).

## 9. Sources

All checked on 2026-12-06.

- [S1] geth v1.17.11 release, 2026-12-03: https://github.com/ethereum/go-ethereum/releases/tag/v1.17.11
- [S2] geth downloads page (builder keys; "Mac users should get their builds from Homebrew or compile themselves"): https://geth.ethereum.org/downloads
- [S3] Official geth build store listings: https://gethstore.blob.core.windows.net/builds?restype=container&comp=list&prefix=geth-linux-amd64-1.17.11 , `…prefix=geth-windows-amd64-1.17.11`, `…prefix=geth-darwin-arm64` (latest stable 1.15.6)
- [S4] Lighthouse v8.3.3 release, 2026-11-09 (assets; PGP key `15E66D941F697E28F49381F426416DC3F30674B0`): https://github.com/sigp/lighthouse/releases/tag/v8.3.3
- [S5] Lighthouse v8.0.0 release notes, "last Lighthouse release supporting Windows": https://github.com/sigp/lighthouse/releases/tag/v8.0.0
- [S6] Lighthouse book v8.3.3, installation (Windows not officially supported; system requirements): https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/installation.md
- [S7] Lighthouse book v8.3.3, binary platforms: https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/installation_binaries.md
- [S8] Lighthouse v8.1.0 notes ("Remove Windows CI jobs (#8362)", "Remove Windows in the documentation (#8628)"): https://github.com/sigp/lighthouse/releases/tag/v8.1.0 ; open issue "Regular panic crash on Windows": https://github.com/sigp/lighthouse/issues/6467
- [S9] Lighthouse v8.3.3 `bn` CLI reference: https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/help_bn.md
- [S10] Lighthouse v8.3.3 `vc` CLI reference: https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/help_vc.md
- [S11] Lighthouse v8.3.3 `validator-manager create` reference and guide: https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/help_vm_create.md , https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/validator_manager_create.md
- [S12] Lighthouse book, doppelganger protection: https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/validator_doppelganger.md
- [S13] Lighthouse book, slashing protection (EIP-3076 import/export): https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/validator_slashing_protection.md
- [S14] Lighthouse book, checkpoint sync: https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/advanced_checkpoint_sync.md
- [S15] Lighthouse book, voluntary exits (CL exit, EL exit after Pectra): https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/validator_voluntary_exit.md
- [S16] Lighthouse book, consolidation (0x02 one-way): https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/validator_consolidation.md
- [S17] geth v1.17.11 flags: https://github.com/ethereum/go-ethereum/blob/v1.17.11/cmd/utils/flags.go
- [S18] EIP-2333, BLS12-381 key generation: https://eips.ethereum.org/EIPS/eip-2333
- [S19] EIP-2334, BLS12-381 deterministic account hierarchy: https://eips.ethereum.org/EIPS/eip-2334
- [S20] EIP-2335, BLS12-381 keystore: https://eips.ethereum.org/EIPS/eip-2335
- [S21] EIP-3076, slashing protection interchange format: https://eips.ethereum.org/EIPS/eip-3076
- [S22] EIP-7002, execution layer triggerable withdrawals: https://eips.ethereum.org/EIPS/eip-7002
- [S23] EIP-7251, increase the MAX_EFFECTIVE_BALANCE: https://eips.ethereum.org/EIPS/eip-7251
- [S24] EIP-6110, supply validator deposits on chain: https://eips.ethereum.org/EIPS/eip-6110
- [S25] Consensus specs: phase0 constants (`MIN_EPOCHS_TO_INACTIVITY_PENALTY`, `SHARD_COMMITTEE_PERIOD`, `MIN_VALIDATOR_WITHDRAWABILITY_DELAY`) https://github.com/ethereum/consensus-specs/blob/master/specs/phase0/beacon-chain.md ; Electra (`MIN_ACTIVATION_BALANCE`, `COMPOUNDING_WITHDRAWAL_PREFIX`, `apply_pending_deposit`, `process_deposit_request`, signature "not checked by the deposit contract") https://github.com/ethereum/consensus-specs/blob/master/specs/electra/beacon-chain.md
- [S26] Nimbus v26.11.2 release (Linux amd64, Windows amd64, macOS arm64): https://github.com/status-im/nimbus-eth2/releases/tag/v26.11.2
- [S27] Prysm v7.3.3 release (linux-amd64, windows-amd64, darwin-arm64 for beacon-chain and validator): https://github.com/OffchainLabs/prysm/releases/tag/v7.3.3
- [S28] Homebrew `ethereum` formula (1.17.11, arm64 bottles): https://formulae.brew.sh/formula/ethereum
- [S29] Electron `powerSaveBlocker` and `powerMonitor`: https://github.com/electron/electron/blob/main/docs/api/power-save-blocker.md , https://github.com/electron/electron/blob/main/docs/api/power-monitor.md
- [S30] ethers v6 `Mnemonic`: https://docs.ethers.org/v6/api/wallet/#Mnemonic
