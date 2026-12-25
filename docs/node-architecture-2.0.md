# CointMU App 2.0: node architecture

Status: **maintainer decisions N1–N20 recorded on 2026-12-06** ([section 9](#9-decisions)). Docs
only. Implementation starts with Phase 1 ([section 8](#8-implementation-phases)) once the
maintainers approve this revision and answer the follow-up questions O2–O5 (O1 was decided on
2026-12-06, [9.1](#91-maintainer-decisions-2026-12-06)).

Branch: `docs/node-architecture-2.0`, PR #186 into `MainPoS`. The version stays at 1.10.0.

## 0. The model, and how to read this document

CointMU follows Ethereum's model (N1):

- **The 6 CointMU servers are validators and gateways.** They run the pool validators that
  delegation stakes with, on Lighthouse, and they serve JSON-RPC, the beacon API and checkpoint
  state to light-mode users. They are not a central dependency: a full-mode user gets chain data
  from the P2P network, not from the servers.
- **Users choose.** Only delegate: light mode is enough. Become a solo validator: full mode. Every
  PC (Windows x64, Linux x64, macOS arm64) can run a full node and a solo validator.
- **Client diversity.** The app runs **geth + Nimbus**; the servers run geth + Lighthouse. A bug
  in one consensus client then cannot take every CointMU validator down at once.

Conventions:

- `[Sn]` cites a source in [section 10](#10-sources). Every version, binary and client feature
  claim has one.
- **UNVERIFIED** marks a claim no source here proves yet, with how it gets checked.
- `Nx` is a maintainer decision ([section 9](#9-decisions)); `Ox` is a follow-up question that the
  Nimbus switch or N20 raised ([9.2](#92-follow-up-questions)).
- Code names refer to `MainPoS` at `2b4ebd6` (the merge of #185).
- This repository is public: the document names no internal host or address. "The devnet host" is
  the one the README's devnet section points at.

### Why Nimbus (history of N1)

The first draft bundled Lighthouse. Checking the official downloads showed that Lighthouse ships no
Windows binary since v8.0.1 (v8.3.3 has none [S4]): the v8.0.0 notes call it "the last Lighthouse release supporting
Windows" [S5], Windows CI was removed (#8362 [S6]) and a Windows crash issue is open (#6467 [S6]).
Nimbus v26.11.2 publishes official binaries for Linux x64, Windows x64 and macOS arm64 [S18], so
the maintainers chose Nimbus for the app and kept Lighthouse on the servers.

## 1. Network profiles and light mode

### 1.1 From devnet mode to network profiles

Today `src/main/devnet/` holds a dev-only mode (#180): `resolveDevnetConfig` reads
`MAIN_VITE_DEVNET*`, a packaged app ignores it, `checkDevnetChain` refuses any chain but 19129,
and `nodeHttpUrl` routes RPC to the devnet. 2.0 generalizes this into **network profiles**: a
constant per network, compiled into the app, in a new `src/main/network/` folder (the devnet
config and chain check move there; the beacon client moves to `src/main/beacon/`).

| Field                                                          | mainnet                                                                                        | devnet                                                    |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `id`                                                           | `mainnet`                                                                                      | `devnet`                                                  |
| `chainId`                                                      | 1912                                                                                           | 19129                                                     |
| `endpoints[]`                                                  | the 6 servers, `internal` kind only for now (N4)                                               | 1 entry, the devnet host's RPC and read-only beacon proxy |
| `chainConfig` (`sha256` per file)                              | CointMU-Node's `config.yaml`, `genesis.ssz`, boot ENRs, EL genesis and bootnodes, pinned (N12) | the devnet's, pinned the same way                         |
| `genesisValidatorsRoot`, `beaconGenesisTime`, `slotDurationMs` | from `chainConfig` (N12)                                                                       | from the devnet genesis                                   |
| `depositContract` (`address`, `block`)                         | from `chainConfig` (N12)                                                                       | from the devnet genesis                                   |
| `stakingPoolRegistry`                                          | `null` until deployed                                                                          | the devnet fixture, or `null`                             |
| `userDataSuffix`                                               | none                                                                                           | `-devnet` (keeps `DEVNET_USER_DATA_SUFFIX`)               |

An endpoint has a `kind` (N4):

| Kind       | Address                               | TLS                                                                                 | Status                                                           |
| ---------- | ------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `internal` | an internal address (campus/ZeroTier) | self-signed certificate, **SPKI pins required**, as the telemetry server does today | the only kind filled in for 2.0                                  |
| `public`   | a domain                              | public CA certificate; SPKI pins optional                                           | empty; adding entries later is a profile change in a new release |

The pins are checked the way `diagnostics/telemetryTransport.ts` checks them: a dedicated Electron
session partition with `setCertificateVerifyProc`, and requests through that session's `fetch`.
Gateway calls move from Node's global `fetch` (what `callGethHttp` uses today) to that session.
Going public later adds `public` entries and changes nothing else. Endpoint lists are build-time
variables, not source, because this repository is public (P1–P3, [9.3](#93-phase-1-decisions-2026-12-06)).

Rules:

- **Packaged builds contain official profiles only**, with no custom URLs, no URL setting and no
  environment override. A custom RPC URL is the classic phishing vector; without the setting there
  is nothing to talk a user into.
- **Public releases contain `mainnet` only; `devnet` only in internal QA builds** (N3), behind a
  build-time flag that the release workflow never sets.
- In an unpackaged run, `MAIN_VITE_DEVNET=1` keeps working as #180 does. `resolveDevnetConfig`'s
  rule that `isPackaged` wins stays, with its tests.
- Each profile keeps its own userData folder, so wallets, validator keys, slashing databases and
  indexes of different chains never mix. Switching profile restarts the app.
- Signing always uses the profile's `chainId` (EIP-155), never a chain ID a server reports. A lying
  server can refuse or misreport, but it cannot make the user sign for another chain.

### 1.2 Endpoint selection, health check and failover

A main-process `EndpointSelector` owns "which gateway do we talk to". `nodeHttpUrl` and the beacon
client ask it instead of reading a fixed URL. The renderer never sees a URL: calls keep going
renderer → IPC → main → gateway, so the renderer CSP does not change.

Health probe per endpoint, each call with `PROBE_TIMEOUT_MS = 3_000` (Beacon API routes [S33]):

| Check            | Call                                  | Healthy when                                                     |
| ---------------- | ------------------------------------- | ---------------------------------------------------------------- |
| Chain            | `eth_chainId`                         | equals `profile.chainId`                                         |
| Execution sync   | `eth_syncing`, `eth_blockNumber`      | not syncing; head no more than 8 blocks behind the best endpoint |
| Beacon chain     | `GET /eth/v1/beacon/genesis`          | `genesis_validators_root` equals the profile's                   |
| Beacon sync      | `GET /eth/v1/node/syncing`            | `is_syncing` false, `is_optimistic` false                        |
| Deposit contract | `GET /eth/v1/config/deposit_contract` | chain ID and address equal the profile's                         |

The devnet proxy allows every GET, so all of these work there.

Selection and failover:

1. At start, probe every endpoint in parallel; pick the healthy one with the lowest latency.
2. Keep it until a call fails, times out, or a probe finds it unhealthy. Then move to the next
   healthy one and run the chain checks on it **before** the first call goes out ("chain ID check
   on every connect").
3. A failed endpoint backs off (30 s, doubling, capped at 5 min) before it is probed again.
4. Re-probe every endpoint every 60 s in the background.
5. Execution and beacon calls fail over separately, but both must come from endpoints that passed
   the chain checks.

| Constant               | Value  | Note                                  |
| ---------------------- | ------ | ------------------------------------- |
| `PROBE_TIMEOUT_MS`     | 3 000  | health probe                          |
| `RPC_READ_TIMEOUT_MS`  | 10 000 | today's `GETH_IPC_DEFAULT_TIMEOUT_MS` |
| `BEACON_TIMEOUT_MS`    | 10 000 | already in `beaconClient.ts`          |
| `BROADCAST_TIMEOUT_MS` | 15 000 | `eth_sendRawTransaction`              |
| `PROBE_INTERVAL_MS`    | 60 000 |                                       |

In full mode the local node joins the selector as the preferred source once it is synced
([2.6](#26-switching-between-light-and-full-while-the-app-runs)).

### 1.3 Cross-check between two gateways (N5: on)

Always on in light mode, with no setting:

- **Finalized check.** Every probe round compares the finalized execution block hash
  (`eth_getBlockByNumber("finalized")`) and the beacon finalized checkpoint
  (`/eth/v1/beacon/states/head/finality_checkpoints`) of the selected gateway with one other
  healthy gateway. Head data is not compared; it may differ by a block.
- **Sends.** Before a send, nonce and balance from a second gateway are compared with the first,
  and the signed transaction is broadcast to two gateways (a raw transaction is idempotent).
- A mismatch marks the selected gateway unhealthy, switches, and shows a warning with both values.
  Reading is never blocked.
- With only one healthy gateway, sends show "Could not double-check with a second server" and the
  user may still send.

Comparison rules (phase 5):

- Healthy gateways may be up to 8 head blocks apart, and one may finalize first. Execution data
  (finalized hash, nonce, balance) is compared at the lower of the two block numbers, never at
  `latest` or the `finalized` tag. Beacon checkpoints are compared only when both report the same
  finalized epoch; a different epoch skips that round.
- A gateway that does not answer during a check is no mismatch: the finalized check skips the
  round, and a send counts as unchecked.
- A beacon checkpoint mismatch fails the selected endpoint for execution and beacon alike.
- A mismatched endpoint stays out of use until the user dismisses the warning, so a lying gateway
  cannot win the selection back on the next probe round.
- The nonce and balance check also reads the block hash at the compared height. Different blocks
  there are a fork at the tip, not a lie: the send counts as unchecked.
- A send mismatch stops the send and shows both values; pressing Send again checks the new pair.
  The dApp approval view has no pre-send check; broadcast-to-two covers every sender.
- Broadcast: the first hash either gateway returns wins. "already known" or "nonce too low" counts
  as sent once that gateway finds the transaction by hash. Only when both refuse for real is the
  selected gateway's error shown.
- The mismatch warning stays until the user dismisses it; a failure banner shows first.

It does not protect against all gateways lying together. Full mode removes that trust.

### 1.4 When no gateway answers, and off campus (N4)

For now the gateways are reachable only from the campus network or over ZeroTier. The app
distinguishes two cases without contacting any third-party host:

| Situation                                                                                                         | Banner                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every endpoint fails at the network level (timeout, refused, unreachable, DNS) and none ever answered in this run | "Can't reach the CointMU servers. They are only reachable from the campus network or over ZeroTier for now. Connect to ZeroTier, or switch to full node mode." Buttons: Retry, Full node mode. |
| Endpoints answered earlier in this run and now fail                                                               | "Lost connection to the CointMU servers. Balances below are from {time}." Button: Retry.                                                                                                       |
| Endpoints answer but fail the chain checks                                                                        | "The CointMU servers returned data for another network. Nothing was sent." (also reported to telemetry, which is the case to investigate)                                                      |

In all three: balances and history stay visible, greyed, with the time they were read; send,
deposit, stake and every other write are disabled with the reason on the button; the background
backoff keeps going; the app never falls back to an unofficial endpoint. The ZeroTier wording is
dropped from the first banner in the release that adds `public` endpoints.

### 1.5 What changes from the 1.x node lifecycle

Rows are the **pending node decision** rows of #185 (sections A–E of its body).

| #185 row                                                                                                      | Light mode (default)                                                                                           | Full mode                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| D: bundled geth **1.10.26** (`resources/bin/*`, mac build, `electron-builder.yml` extraResources)             | **Removed from the installer** (N19).                                                                          | geth 1.17.11 [S1], downloaded on first use ([2.2](#22-download-on-first-use-n19)). 1.10.26 predates Shanghai and cannot run PoS.         |
| D: Windows supervisor (`native/geth-supervisor`)                                                              | Not started.                                                                                                   | **Kept** for geth, extended to Nimbus ([2.3](#23-process-lifecycle)).                                                                    |
| D: orphan stop (`orphanedGeth.ts`, `orphanReadiness.ts`, stop-wait overlay)                                   | Runs once at start, to stop a 1.x geth left by an older version.                                               | **Generalized** to two PID files and matchers (geth, Nimbus).                                                                            |
| D: ports (`ports.ts`)                                                                                         | No ports opened.                                                                                               | **Extended**: Nimbus TCP/UDP/QUIC, REST, keymanager.                                                                                     |
| D: startup gate (`nodeStartup.ts`, `STARTUP_DONE`, `IS_STARTING`)                                             | Gate opens after the first endpoint probe.                                                                     | Steps: stop orphans, prepare config and JWT, spawn geth, spawn Nimbus.                                                                   |
| D: genesis init (`gethInit.ts`, `genesis.ts`, `resources/genesis.json`, ethash)                               | **Deleted.** Light mode needs no genesis.                                                                      | **Replaced** by the 1912 genesis with the PoS fork settings from CointMU-Node (N12; the chain continues through an in-place merge, N20). |
| D: process, IPC endpoint, watcher, readiness, `windowsShutdown.*`                                             | Not used.                                                                                                      | **Kept** for geth; Nimbus gets its readiness rule.                                                                                       |
| D: binary copy (`gethBinaryCopy.ts`) and `scripts/appimage-check/`                                            | Not used.                                                                                                      | **Deleted**: binaries live in the userData cache, not in the AppImage, so nothing needs copying out of it.                               |
| D: recovery (`gethRecovery.ts`, `chaindataQuarantine.ts`, `recoveryPathGuard.ts`, stall watchdog, classifier) | Not used. **The keystore guard in `recoveryPathGuard.ts` stays** (a 1.x geth datadir can hold a `keystore/`).  | **Kept** for geth; Nimbus crash rules in [2.3](#23-process-lifecycle).                                                                   |
| D: chain data move, copy, resync                                                                              | Hidden.                                                                                                        | **Kept**, covering the Nimbus database too, never its `validators/` and `secrets/` folders ([3.3](#33-safety-against-slashing)).         |
| D: bootnodes and network settings                                                                             | Hidden.                                                                                                        | **Kept**; sync mode fixed to snap (the consensus client drives sync after the merge); NAT off by default (N16).                          |
| D: geth telemetry (`gethReporting.ts`)                                                                        | Reports gateway failures by endpoint id.                                                                       | **Kept**, plus Nimbus crash classes. Never a key, a pubkey or a path with a user name.                                                   |
| A12: quit confirmation                                                                                        | **Deleted.**                                                                                                   | **Replaced**: confirm while syncing, and always while a validator runs ([3.6](#37-keeping-the-validator-online)).                        |
| A17: peer watchdog                                                                                            | Not used.                                                                                                      | **Kept** for geth; Nimbus reports peers through `/eth/v1/node/peer_count`.                                                               |
| A18 and C: `mining.lowPriority`                                                                               | Copied to **`node.lowPriority`** by the store migration before the `mining` section is deleted.                | Applied to geth only. Nimbus also runs the validator duties, so it keeps normal priority.                                                |
| B3: `features/node-status`                                                                                    | Selected gateway, its health, the last probe.                                                                  | Local geth and Nimbus sync, peers, validator state.                                                                                      |
| B4: sidebar Staking hidden outside devnet                                                                     | **Shown** once the profile has gateway endpoints and pinned `chainParams`; beacon IPC for every profile.       | Same.                                                                                                                                    |
| B6: dashboard staking tiles                                                                                   | From the gateway beacon API.                                                                                   | From the local Nimbus REST API.                                                                                                          |
| B21: explorer supply estimate                                                                                 | **None** (N13).                                                                                                | Not in 2.0 either; a follow-up if wanted.                                                                                                |
| D: ethash DAG files                                                                                           | The 1.x cleanup offer stays (#185 decision 3).                                                                 | Same.                                                                                                                                    |
| new: 1.x chain data (the 1.x geth datadir under `chainDataRoot`)                                              | **Offered for deletion** like the DAG files: only while it exists, never automatic, with a confirmation (N18). | Not reused: the full node snap-syncs from peers into a fresh datadir.                                                                    |
| new: explorer index (`explorer-index/1912`)                                                                   | **Kept and migrated**, never deleted ([section 4](#4-explorer-block-index-n20)).                               | Same.                                                                                                                                    |
| E: README "Build geth 1.10.26 for Apple Silicon"                                                              | **Replaced** by the 1.17.11 CI build ([2.1](#21-versions-and-platform-matrix)).                                | Same.                                                                                                                                    |

Light-mode load on the gateways (N13): the explorer index and the token scanner cap their **first**
backfill to the last 7 days, then continue incrementally from the last indexed block
([4.4](#44-data-source-and-backfill)).

## 2. Full node mode: geth + Nimbus

### 2.1 Versions and platform matrix

Latest stable releases on 2026-12-06:

- **geth v1.17.11**, released 2026-12-03 [S1]. The devnet runs the same version.
- **Nimbus v26.11.2**, released 2026-12-01 [S18]. The only newer build is `nightly`, a pre-release.
  Its notes rate it "medium-urgency" for networks other than Hoodi [S18].

What was verified on 2026-12-06:

- geth: each archive's PGP signature with the publisher's key: Linux Builder `FDE5 A1A0 44FA 13D2
F7AD A019 A61A 1356 9BA2 8146`, Windows Builder `C4B3 2BB1 F603 4241 A9E6 50A1 9417 309E D2A6
7EAC` (key IDs as listed on the downloads page [S2]). Good signature on both.
- Nimbus publishes **no PGP signature for its binaries**. It publishes SHA512 sums of each binary
  in the release notes and asks users to verify them [S18][S25]. Its `v26.11.2` git tag is
  PGP-signed (key ID `3D7A11A0156519DC`, shown as verified by GitHub) and points at commit
  `a90a9ded`, which is in the archive names [S18]. All six Nimbus binaries matched the SHA512 sums
  in the notes.
- All binaries were hashed, not run.

| Platform    | geth 1.17.11                                                                                                                                                                                                                               | Nimbus 26.11.2 (`nimbus_beacon_node`)                                                                                                                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Linux x64   | Official [S3]. Archive `geth-linux-amd64-1.17.11-8f1cb155.tar.gz` sha256 `47e139a3c1f5920fe334edc1b0001d373918ab65dbb8a019adc349c6072025ab`; `geth` sha256 `0abd10aa1ade75ef4caab7a18cfd2a5b3cdc8ba2ef2acdba5a3bf749ffb406a2` (64 MB).     | Official [S18]. Archive `nimbus-eth2_Linux_amd64_26.11.2_a90a9ded.tar.gz` sha256 `333fd1d9b01168e7afc2ecbff2b8043621be74f3e87029297fc7015346cca64e`; binary sha256 `0ed1687ff83243a34e6dcc515d641d0cec7e090ee1e9064ef758affd7bdce366` (114 MB).                    |
| Windows x64 | Official [S3]. Archive `geth-windows-amd64-1.17.11-8f1cb155.zip` sha256 `bfe129ff2047f9a0086a98bc689cc14e61562d8b2a4e370059aa30392e125187`; `geth.exe` sha256 `74200074afe84afae1e37e8b6b74e3a38713564bde184da14e59a2622f18e36b` (126 MB). | Official [S18]. Archive `nimbus-eth2_Windows_amd64_26.11.2_a90a9ded.tar.gz` sha256 `ce3e4689627bc751171ec9e33023c579e56d0e532f2616bfb20d70f98edbb802`; `nimbus_beacon_node.exe` sha256 `1e763ee988bade7b077a03ae4c59495c7c91f4aeec116300a87622ff77db1f48` (74 MB). |
| macOS arm64 | **No official build** after 1.15.6 [S3]; the downloads page points Mac users to Homebrew or a source build [S2]. **Built in our CI** (N2), see below.                                                                                      | Official [S18]. Archive `nimbus-eth2_macOS_arm64_26.11.2_a90a9ded.tar.gz` sha256 `70d22ceef5eb47cc9346e2de3c28cd43acbd9a1f87b877d0eca0617bacb52421`; binary sha256 `9f3f45367af65e32c227b37848a65f969fc8900ec203bc378084bafcb412a705` (76 MB).                     |

The archives also contain `nimbus_validator_client`; the app does not use it
([2.3](#23-process-lifecycle)).

**macOS geth (N2).** The release workflow builds `v1.17.11` on its macOS arm64 runner the way
`scripts/mac-geth/build.sh` builds 1.10.26 today (#167): pinned commit, pinned Go, pinned Xcode,
expected sha256, and two runners must produce the same bytes. Because the app no longer ships geth
in the installer (N19), the built archive is attached to the CointMU App GitHub release, and its
sha256 goes into `pins.json` (O4). `scripts/mac-geth/check-app.sh` changes from "init the ethash
genesis" to "`geth version` reports 1.17.11 and the pinned commit". The Go and Xcode pins for
1.17.11 are **UNVERIFIED** until the first CI build.

### 2.2 Download on first use (N19)

geth and Nimbus are **not in the installer**. The installer shrinks by the 1.10.26 geth it ships
today (42 MB Linux, 69 MB Windows).

**`resources/node-binaries/pins.json`**, compiled into the app, lists per client, version and
platform: the download URL, the archive sha256, the path inside the archive, the binary sha256,
and the forks that version supports (for N15). Exact versions only, never "latest".

Flow, when the user turns on full mode or starts becoming a validator:

1. Show the download size and ask.
2. Download into `<userData>/node/bin/.partial/` with a timeout and resume support.
3. Check the archive sha256 against `pins.json`. On mismatch, delete it and stop with "Download
   failed verification".
4. Extract into `<userData>/node/bin/<client>-<version>/`, check the binary sha256, set it
   executable.
5. Before **every** spawn, check the binary's sha256 again (it is cheap next to a node start, and it
   catches a tampered cache).
6. Cached versions stay until a newer pinned version has run successfully; then the old one is
   deleted.

**Where PGP fits.** The runtime check is sha256 against bytes pinned in the signed app; PGP adds
nothing once the exact bytes are pinned. PGP is checked when a pin is created or changed, in CI:
geth archives against the builder keys, Nimbus through its signed tag and the SHA512 sums in its
release notes, macOS geth through the two-runner reproducible build (O2).

Size and source per platform, from the matrix above: geth 64–126 MB, Nimbus 74–114 MB
uncompressed. Downloads come from the official geth build store, the Nimbus GitHub release, and
(macOS geth) the CointMU App GitHub release.

**Weekly pin check (N19).** A scheduled workflow, `.github/workflows/node-pins.yml`, runs weekly
and on demand:

1. Reads the latest non-pre-release version of geth (GitHub releases of `ethereum/go-ethereum`)
   and Nimbus (`status-im/nimbus-eth2`), and compares with `pins.json`.
2. If newer: downloads the archives, runs the PGP/tag/SHA512 checks above, computes the sha256
   pins, and opens an issue titled `chore(node): bump <client> to <version>` (one per client,
   updated rather than duplicated). The issue gives the new `pins.json` entry, for geth the new
   `scripts/mac-geth/geth.env` values, the checks that passed, the release notes link and their
   urgency line. A maintainer opens the bump PR from it, so CI runs on that PR as usual.
3. If a check fails, it opens an issue that names the failure, never bump values.
4. Permissions: `contents: read` and `issues: write` on that job only. It pushes nothing and opens
   no PR: PRs opened with `GITHUB_TOKEN` start no other workflows [S37], so a bot PR would have no
   checks.

Decisions for the check (#198, 2026-12-08):

- **Pinned keys.** The keys live in `scripts/node-pins/keys/`: the geth Linux builder
  `FDE5A1A044FA13D2F7ADA019A61A13569BA28146` signs only linux-x64, the geth Windows builder
  `C4B32BB1F6034241A9E650A19417309ED2A67EAC` only win32-x64, and the Nimbus tags are signed by
  `1E72A466C7FB1B467522FEB63D7A11A0156519DC` (from github.com/tersec.gpg; it is not on the public
  keyservers). A release signed by any other key fails closed: an issue asks the maintainers to vet
  the new key and add it to that folder.
- **Issue, not PR (D1).** The workflow uses `GITHUB_TOKEN` and opens issues only, so no
  repository setting and no stored token are needed. A GitHub App token or a fine-grained PAT
  would let it open PRs that run CI; that is up to the maintainers.
- **Where the workflow lives.** Schedules run only from the default branch, so
  `node-pins.yml` lives on `main` only. It checks out `PINS_BRANCH` (`MainPoS` until 2.0 reaches
  `main`, then `main`) and runs the scripts and reads `pins.json` from there. MainPoS gets the
  file only through the main → MainPoS sync, so the sync never conflicts on it.
- **macOS geth (D2).** The geth entry in the issue has linux-x64 and win32-x64 and no
  darwin-arm64. The issue asks the maintainers to run the release dry run on the bump PR branch
  and to pin darwin-arm64 into the same PR. `pins.test.ts` and `check-pins.sh` keep that PR and
  any release red until then.

Nothing merges by itself; a bump is a normal reviewed PR and then a normal app release.

### 2.3 Process lifecycle

Two processes: **geth** and **`nimbus_beacon_node` with its built-in validator client**.

Why not the separate `nimbus_validator_client`: Nimbus runs validators inside the beacon node by
default, calls that "a simple, safe and efficient way to run a validator", and warns that "all
slashings with known causes have been linked to overly complex setups involving separation between
beacon node and validator client" [S23]. One process also means one fewer PID file, port set and
crash path (O5).

```text
<userData>/node/
  bin/            downloaded, pinned binaries (2.2)
  geth/           geth --datadir
  nimbus/         nimbus_beacon_node --data-dir (database)
  nimbus/validators/  keystores (0700)
  nimbus/secrets/     keystore passwords (0700, files 0600), see 3.1
  hold/           keystores taken out of service (held, blocked or moved out), never read by Nimbus:
                  hold/<pubkey>-<ms>/validator/keystore.json, secret, slashing_protection.json
  jwt.hex         32 random bytes, hex, 0600, created once
  keymanager.token   0600 (N11)
  geth.pid  nimbus.pid
```

Nimbus requires `data-dir`, `validators` and `secrets` to be owned by the user with 0700 (files
0600), and on Windows user-only ACLs, which it shows how to set with `icacls` [S24]. The app
creates them that way on every platform.

Arguments (geth flags from the v1.17.11 source [S9]; Nimbus options from the v26.11.2 book [S19]):

- geth: `--datadir`, `--networkid <chainId>`, `--syncmode snap`, `--http --http.addr 127.0.0.1
--http.port <scanned>`, `--authrpc.addr 127.0.0.1 --authrpc.port <scanned> --authrpc.jwtsecret
<jwt.hex>`, `--ipcpath <existing ipcPath.ts>`, `--port <scanned>`, `--bootnodes <profile>`,
  `--nat none` (N16). The HTTP method allowlist (`security/rpcMethodPolicy.ts`) stays in front.
- Nimbus: `--network=<profile chainConfig dir>` (a custom network directory with `config.yaml`,
  `genesis.ssz` and boot ENRs [S19][S29]), `--data-dir`, `--el=http://127.0.0.1:<authrpc>
--jwt-secret=<jwt.hex>`, `--tcp-port`, `--udp-port`, `--quic-port` (defaults 9000, 9000, 9001,
  all scanned), `--nat=none` (N16), `--rest --rest-address=127.0.0.1 --rest-port=<scanned>`,
  `--keymanager --keymanager-address=127.0.0.1 --keymanager-port=<scanned>
--keymanager-token-file=<keymanager.token>` (N11), `--suggested-fee-recipient=<wallet address>`
  (N17), `--payload-builder=false` (N17; also the default [S19]), and the checkpoint options in
  [2.4](#24-checkpoint-sync). `--doppelganger-detection` stays at its default, true (N10).

Only the P2P ports listen on all addresses; the engine API, REST and keymanager bind 127.0.0.1.
Nimbus's keymanager port defaults to the REST port (5052) [S19]; the app gives it its own scanned
port so the token-protected API and the open REST API stay apart. Every port goes through
`ports.ts`' scan (the collision it handles for 8551 applies to 9000 and 5052 too).

**Start order** (after the window and IPC handlers exist, as `runNodeStartup` does today):

1. Stop orphans: Nimbus first, then geth. A Nimbus orphan holds the validator keys; it must be
   confirmed gone before anything else ([3.3](#33-safety-against-slashing)). If the stop cannot
   be confirmed, the key moves to `hold/` (`held`, reason `orphan`) and the start is refused.
2. Prepare: verify binaries (2.2), copy the profile's `chainConfig` and check its sha256 (N12),
   create `jwt.hex` and `keymanager.token`, scan ports.
3. Spawn geth. Ready when its IPC endpoint answers (`gethReadiness.ts`).
4. Run the guard checks for the validator key, if there is one ([3.3](#33-safety-against-slashing)).
   If they fail, the key goes to `hold/` first and Nimbus starts without it. A held key is
   checked again once per epoch; when it is released and full mode runs, the full node
   restarts, so the key always loads at a Nimbus start and doppelganger detection applies.
5. Spawn Nimbus. Ready when `GET /eth/v1/node/health` answers 200 or 206.
6. Open the startup gate.

**Stop order** is the reverse: Nimbus, then geth. Each gets SIGINT (on Windows CTRL_BREAK through
the supervisor), a grace period, then a kill. geth keeps `GETH_GRACEFUL_TIMEOUT_MS = 15_000`.
Nimbus gets CTRL_C on Windows, not CTRL_BREAK: v26.11.2 installs its graceful handler with the C
runtime's `signal(SIGINT)`, which receives CTRL_C only. Phase 10 measured both (Task A12, numbers
only):

- **Windows (CI, `windows-nimbus-check`):** CTRL_C through the supervisor stops Nimbus cleanly in
  0.46 s ("Shutting down reason=SIGINT", then "Databases closed"); CTRL_BREAK crashes it
  (0xC0000005, no "Databases closed"); the data folder ACL has one owner ACE. Ready took 4.4 s.
- **Linux (devnet 19129, a test machine, `userData` copy, no keys):** Nimbus "Shutting down" to
  "Databases closed" 0.30 to 0.31 s (8 stops: switch to light, quit); geth "Got interrupt" to
  "Blockchain stopped" 0.02 to 0.38 s (11 stops). Spawn to ready: geth 0.9 to 1.2 s, Nimbus 3.4
  to 4.4 s with a database (7 starts) and 8.3 s on the first start with the checkpoint download.

`NIMBUS_GRACEFUL_TIMEOUT_MS` follows the rule "largest stop × 2, rounded up to 5 s, at least
15 s": it stays 15 000. `NIMBUS_READY_TIMEOUT_MS` stays 120 000 although the rule gives 20 000:
the measurement on a real Windows machine (real chain, real disk, Defender) is part of phase 19,
and a Nimbus that exits fails the start at once anyway. After the devnet P2P fix (2.4), the same
machine measured the stops that needed a synced node, each by switching to light: during backfill
Nimbus 0.31 to 0.40 s and geth 0.06 to 0.26 s (3 stops); after 2 h 24 min following the head
Nimbus 0.31 s and geth 0.13 s (1 stop). Nimbus stopped before geth every time. These stay far below both 15 s grace periods,
so neither constant changes.
**Exit 129** (doppelganger found): the supervisor moves each loaded key to `hold/` as `blocked`
and records the exit time as the key's last run here; the header shows the red alert.

**A killed main process** leaves Nimbus running on Linux and macOS (geth has its watcher,
Nimbus has none); the next start stops it as an orphan first (seen on the devnet run: stopped in
0.45 s, then geth and Nimbus started).

**Crashes:**

- geth: today's recovery path (classifier, quarantine, stall watchdog, keystore guard).
- Nimbus **exit code 129**: doppelganger detection found the key live elsewhere [S20]. The app
  never restarts Nimbus with that key: it moves the keystore to `hold/`, sets the key state to
  `blocked`, restarts Nimbus without it (the full node keeps running), and shows a red, blocking
  alert ([3.3](#33-safety-against-slashing)).
- Nimbus, any other exit: restart with backoff, at most 3 times in 10 minutes, then an error state
  with "Retry". A corrupt database gets the quarantine-then-resync offer geth has.

**Orphans:** `orphanedGeth.ts` becomes one module with two PID files. `isOwnGethCommandLine`
becomes a matcher per binary (`geth --datadir`, `nimbus_beacon_node --data-dir`) whose data
directory lies in our node root. The readiness wait, SIGINT and kill steps stay. Done in phase 9:
`isOwnNodeCommandLine`, `nodePidFile.ts` (`<node>/geth.pid`, `<node>/nimbus.pid`, and the 1.x
`geth.pid` in the 1.x data root), and `stopNodeOrphans`, which every start runs in the order
Nimbus, 2.0 geth, 1.x geth; a Nimbus still running after the kill throws and no geth is touched.
Nimbus takes SIGINT at once (no IPC wait). Both supervisor names (`node-supervisor.exe` and the
1.x `geth-supervisor.exe`) count as ours.

**Windows supervisor:** `native/geth-supervisor` already wraps any executable (`run --grace-ms
--ready-wait-ms -- <binary> args`), but its readiness logic reads geth's log. It gets a per-child
readiness rule for Nimbus and is renamed `node-supervisor`. Done in phase 9: `run --grace-ms <ms>
--ready-wait-ms <ms> --child geth|nimbus -- <binary> args`; `interrupt <pid>` is unchanged. geth
stays interruptible from "Starting peer-to-peer node" plus 1 s (still true in 1.17.11:
`node.openEndpoints` logs it inside `stack.Start`, and `utils.StartNode` calls `signal.Notify`
after it). Nimbus is interruptible at once: v26.11.2 sets an exit-at-once handler before it opens
anything and the graceful one (`setupStopHandlers`) before it opens its databases.

**Ports (phase 9):** `resolveNimbusPorts` scans P2P (TCP and UDP) from 9000, QUIC (UDP) from 9001,
REST from 5052 and the keymanager from 5053, each skipping the ports chosen before it and geth's
HTTP and auth ports. Phase 10 passes them as arguments.

**Shutdown check (phase 9):** `gethBinaryCopy.ts`, `scripts/appimage-check/` and the AppImage
signal matrix are deleted (1.5 row D). `windows-geth-check.yml` runs the shutdown e2e test on the
pinned geth from `pins.json`, installed the app's way, on Windows and now Linux
(`linux-geth-check`): quit, restart, main process killed (supervisor or watcher), orphan stop. A
stop is clean when geth logs "Got interrupt" and "Blockchain stopped" and its next start reports no
unclean shutdown; geth 1.17 writes that marker without syncing, so on an idle test chain a kill
loses it too, and "Blockchain stopped" is the evidence.

**Startup gate:** `NodeStartupSteps` gets `spawnNimbus`. The validator has its own state
(`none → waiting-for-sync → doppelganger → active`, plus `blocked` and `moved-out`), shown in the
UI, so a slow sync never holds the gate.

### 2.4 Checkpoint sync

Nimbus syncs an empty database from a beacon API with `--external-beacon-api-url`, and with
`--trusted-block-root` it uses its consensus light client to verify the downloaded state against
the network instead of trusting the server [S19][S21]. The app:

1. Reads the finalized checkpoint (`/eth/v1/beacon/states/finalized/finality_checkpoints` and the
   block root) from **two** gateways and requires them to agree.
2. Starts Nimbus with `--external-beacon-api-url=<loopback proxy> --trusted-block-root=<that
root>`. The proxy (R14) forwards to the gateway of the pair that serves the light-client
   bootstrap of that root (`/eth/v1/beacon/light_client/bootstrap/<root>`), and the start is
   refused with `FULL_START_FAILED` when neither does: a Lighthouse gateway can answer 404 for a
   sync committee period it has no data for, and Nimbus v26.11.2 then initializes its database
   from genesis instead of failing (seen on the devnet run).
3. Nimbus backfills older blocks afterwards [S21]; geth syncs from P2P, driven by Nimbus.

The gateways must serve the state download with a rate limit (N13). The devnet proxy allows every
GET, so it does.

**Off campus (R15):** an empty database needs two gateways that answer and agree. With fewer, full
mode does not start and shows the off-campus message; there is no slow sync from genesis. With a
database, full mode starts without any gateway (R13).

**Devnet run (phase 10, Task B6; Linux test machine, `userData` copy, empty node folder):**

- Nimbus asked the proxy for exactly the four `CHECKPOINT_PATHS` kinds: the bootstrap, the
  light-client updates (`start_period=1&count=1`), the finality update and the state by slot.
  The proxy refused none of them (no 403). The state (2.7 MiB) was validated against the
  light-client data.
- Spawn to ready: 8.3 s, checkpoint download included. The proxy port was closed after ready.
- Refusals, each from an empty node folder, with nothing started and light mode kept: one gateway
  configured, and all gateways blocked locally, give the off-campus message; free disk below
  20 GiB gives the disk message.
- **First run: synced not reached.** The devnet's only reachable beacon peer was its Nimbus,
  which custodies a few data columns and keeps none before its own checkpoint, so it could not
  serve range sync; the head stayed at the checkpoint.
- **After the devnet fix** (its Lighthouse now publishes its P2P port and custodies every data
  column; the build's bootnode list names both beacon nodes), from an empty node folder: Nimbus
  ready in about 12 s with the checkpoint download, at the head 2 min 38 s after launch, geth
  synced at 3 min 5 s, and the local node became the preferred source (2.6) at 3 min 7 s.
  Backfill then ran at about 13 slots/s. A restart with a database 2.8 hours behind (about 1 680
  slots) was synced in 6 min 5 s and preferred at 6 min 13 s.
- **Leaving the selector:** a frozen Nimbus (SIGSTOP) was dropped 9.1 s later, at the first check;
  after a real laptop sleep of about two hours it was dropped at the first check after waking; a
  switch to light dropped it at once, before Nimbus got its interrupt. Reads stayed on the
  gateways meanwhile. It came back 8 min after the freeze ended and 15 min after waking.
- **Slow comebacks, a devnet limit:** with one beacon peer that serves blocks, forward sync paused
  about 80 slots short of the head for about 2 minutes on every catch-up, and after the freeze and
  the sleep that peer was gone for about 5 minutes. In one run, 40 minutes after joining, gossip
  blocks from that peer stopped; Nimbus kept following through requests 3 to 7 slots behind, so
  the local node stayed out of the selector by the 2-slot rule and reads stayed on the gateways.
  Discovery still finds only that peer. Chain 1912 needs more than one such peer (migration plan,
  CointMU-Node).

### 2.5 Resources and laptops

**Resources.** For Ethereum mainnet, Nimbus recommends 4 GB RAM and 200 GB disk for the beacon node
alone, and a 2 TB SSD with 16 GB RAM for beacon node plus execution client [S26]. CointMU's chain
is much smaller, so these numbers do not carry over. Real CointMU numbers are **UNVERIFIED**: Phase
19 measures disk, RAM and bandwidth of geth + Nimbus + one validator on the devnet for 48 hours, and
the release sets minimums from that with a margin. The app checks free disk and RAM before it
offers full mode.

**Laptops that sleep** are offline validators:

- Missed attestations cost about what they would have earned. Offline is **not** slashable.
- If the chain stops finalizing for more than `MIN_EPOCHS_TO_INACTIVITY_PENALTY = 4` epochs,
  offline validators lose stake faster (inactivity leak) [S17].
- After waking, Nimbus catches up and validates again. Doppelganger detection runs when Nimbus
  starts ("you will miss two attestations when restarting" [S19]), not after a sleep.
- Sleep cannot be fully prevented: Electron's `prevent-app-suspension` blocker keeps the system
  from idle sleep, not from a closed lid or the user's "Sleep" [S28]. On Linux it is best effort:
  on a desktop without GNOME's session manager or `org.freedesktop.PowerManagement` (measured on
  Hyprland, 2026-12-22) it reports started but blocks nothing. On Windows and macOS the system lists
  the request only while the blocker is on (`power-check.yml`, 2026-12-23). On Windows it is an
  `EXECUTION` request: it blocks idle sleep on S3 systems, but a Modern Standby laptop on battery
  ends it 5 minutes after the sleep timeout (Microsoft, `PowerSetRequest`).

### 2.6 Switching between light and full while the app runs

Setting: Settings → Network → Node mode, stored as `node.mode` (`light` default, `full`).

- **Light → full:** download if needed (2.2), check the fork schedule (N15, [section 6](#6-updates-n15)),
  start the stack in the background. Reads keep going to the gateways. The local node joins the
  `EndpointSelector` as the preferred source once geth reports `eth_syncing: false`, Nimbus
  reports not syncing, and the local head is within 2 slots of the gateways. Reads then switch to
  127.0.0.1 without a restart.
- **Full → light:** if a validator runs, the app warns that it goes offline and asks for
  confirmation. Reads switch to the gateways at once; the stack stops in the background. Data stays
  on disk; "Delete full node data" is a separate action with a size and a confirmation, and never
  touches `validators/`, `secrets/` or `hold/`.
- A failure while switching leaves the app in light mode.

### 2.7 Devnet interop plan: a Nimbus node on devnet 19129

A separate PR in **CointMU-Node** (`feat/devnet-nimbus`). Plan only: it is not written or run as
part of this PR.

What the devnet is today (`devnet/compose.yaml`, `devnet/config/values.env`): geth + Lighthouse
beacon (`--target-peers=0`, `--supernode`, no UPnP) + Lighthouse VC for 64 validators, every fork
up to Fulu from genesis, 6 s slots (`SLOT_DURATION_MS=6000`), an isolated network (`--nodiscover
--maxpeers=0` on geth).

Changes in that PR:

1. Image `statusim/nimbus-eth2:multiarch-v26.11.2` (the official image [S27]), pinned by tag and
   digest in `config/devnet.env` and `versions.md`, like the other images.
2. A second execution client `geth-nimbus` (same pinned geth) with its own datadir and JWT. geth
   and `geth-nimbus` peer through static nodes; both move from `--maxpeers=0` to a small fixed
   number and keep `--nodiscover`.
3. Service `nimbus`: `--network=/genesis/metadata` (the generator's `config.yaml` and
   `genesis.ssz`), `--el=http://geth-nimbus:8551`, the Lighthouse beacon's ENR as its bootstrap
   node, `--nat=none`, REST on the compose network only (not published), keymanager on with a
   token. First start with `--external-beacon-api-url=http://beacon:5052
--trusted-block-root=<finalized root>`, the same path the app uses.
4. The Lighthouse beacon moves from `--target-peers=0` to a small number so the two clients peer.
5. **Key move test:** move 2 validators (for example indices 56–57, not the `vc-offline` 58–59 or
   the 0x02 60–63) from the Lighthouse VC to Nimbus: stop and export from Lighthouse
   (`slashing-protection export` [S7]), remove them from its definitions, import into Nimbus
   (`slashingdb import` [S22]), start. This is the "move validator" flow of
   [3.3](#33-safety-against-slashing).
6. The read-only beacon proxy stays on the Lighthouse beacon; the app's devnet profile does not
   change.
7. `scripts/check-interop.sh`: Nimbus and Lighthouse agree on head and finalized checkpoints; both
   finalize; the moved validators are live (`/eth/v1/validator/liveness`); geth-nimbus follows the
   head.
8. Doppelganger test, only on a freshly reset devnet: start one key on Nimbus while the Lighthouse
   VC still runs it; Nimbus must exit with 129 without signing.

**UNVERIFIED** until that PR runs: Nimbus with `SLOT_DURATION_MS=6000` (the code knows the setting
[S29]) and Fulu column sampling with one Lighthouse supernode peer.

## 3. Solo validator

One validator per install in 2.0 (N14).

### 3.1 Keys

**A separate validator mnemonic** (N7), 24 words, generated by the app. Keys come from it by
EIP-2333 derivation on the EIP-2334 path `m/12381/3600/i/0/0` [S10][S11] and are stored as EIP-2335
keystores [S12]. Reasons:

- **Slashing.** The wallet mnemonic is meant to be typed into several places (this app, the mobile
  app, the extension, the CLI, other wallets). Every place that holds it could derive and run the
  same validator key; two signers with one key is what gets a validator slashed.
- **No mnemonic.** Wallets imported from a private key have none to derive from.
- **Moving machines** moves validator keys, never the wallet secret.
- **A lost validator mnemonic loses the signing key, not the stake:** the withdrawal credentials
  point at the wallet, and the wallet can exit the validator from the execution layer (EIP-7002
  [S14]).

**Generation, in the main process only** (O1, decided). The renderer never sees validator secrets.
Nimbus does not generate keys; its book points to the deposit CLI [S22]. The app does **not**
implement EIP-2333/2334 derivation, the EIP-2335 keystore or deposit signing itself. A new
`src/main/validatorKeys/` module wires together libraries that a production consensus client
ships, at exact versions (no `^` in `package.json`, `package-lock.json` integrity hashes):

| Job                                                                                                    | Library, pinned                                     | License    | Status on 2026-12-06                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mnemonic → master key → EIP-2334 path → secret keys                                                    | `@chainsafe/bls-keygen` 0.4.0 [S38]                 | Apache-2.0 | Latest release 2022-02-22; repository not archived, last push 2025-03-31. Lodestar v2.0.0 (2026-11-30) depends on it in `@lodestar/cli` [S41]. Derivation itself is in `@chainsafe/bls-hd-key` 0.3.0 (Apache-2.0, 2022-02-09) on `@noble/hashes`.                      |
| EIP-2335 keystore create, decrypt, schema check                                                        | `@chainsafe/bls-keystore` 3.1.0 [S39]               | MIT        | Latest release 2024-07-15; repository not archived, last push 2024-07-15, 8 open issues. Lodestar v2.0.0 depends on it in `@lodestar/cli` [S41]. Crypto from `ethereum-cryptography` 2.x.                                                                              |
| BLS: secret key → public key, sign, verify                                                             | `@chainsafe/blst` 2.2.0 [S40]                       | Apache-2.0 | Latest release 2024-10-29; repository last push 2025-12-05. Node-API wrapper of supranational `blst`; prebuilt for `linux-x64-gnu`, `win32-x64-msvc` and `darwin-arm64`. Lodestar used it through v1.46.0 and replaced it with its own native module in v1.47.0 [S41]. |
| SSZ containers and roots (`DepositMessage`, `DepositData`, `ForkData`, `SigningData`, `VoluntaryExit`) | `@lodestar/types` 2.0.0 with `@chainsafe/ssz` [S42] | Apache-2.0 | Lodestar's own type package, released with v2.0.0; `@chainsafe/ssz` 1.9.3 released 2026-12-04.                                                                                                                                                                         |

The mnemonic itself (24 words from 32 bytes of `crypto.randomBytes`) uses ethers `Mnemonic`, already
a dependency [S30]. The only glue the app writes is `compute_domain` and `compute_signing_root` from
the consensus specs [S17] (a few lines over the `ForkData` and `SigningData` containers), because
Lodestar's versions live in `@lodestar/state-transition`, which pulls in `@lodestar/native`, and that
has no Windows build [S41]. The CI cross-check below covers that glue.

Audit status, stated plainly: no published audit was found for `bls-keygen`, `bls-hd-key`,
`bls-keystore` or the `blst-ts` binding. The primitives under them are audited: supranational `blst`
by NCC Group in 2021, with formal verification by Galois ongoing [S43]; `@noble/hashes` and
`ethereum-cryptography` by Cure53 [S44]; `@scure/bip39` [S44]. "Production" here means
Lodestar uses or used the package, not that it was audited.

Library rules:

- `@chainsafe/bls-keystore` defaults to PBKDF2 [S39]. The app passes scrypt parameters explicitly
  (`n = 262144`, `dklen = 32`, a random salt), the KDF `ethstaker-deposit-cli` uses.
- `create()` does not check that the public key matches the secret [S39]. The app computes the
  public key with `blst`, then decrypts the new keystore and compares before it writes anything.
- `@noble/curves` is **not** added: `blst` already verifies signatures (N9 amended, see 9.1).
- `blst` is a native module. Verified in Phase 11 (2026-12-09, `validator-keys.yml` job
  `blst-load`): electron-builder unpacks the prebuilt `.node` file into `app.asar.unpacked`, and
  Electron 45.4.1's main process loads it from a packaged app on Linux x64, Windows x64 and
  macOS arm64. The job reruns on every PR that touches these packages. If it ever fails, the
  fallback is ChainSafe's `@chainsafe/bls` with its WASM back end, decided with the maintainers
  then.
- `@lodestar/types` exports only an `import` entry, which the CommonJS main bundle cannot
  `require`, so electron-vite bundles it into main instead of externalizing it (Phase 11).
- Bumps go through a normal reviewed PR that reruns the CI checks below.

**CI checks** (Phase 11, every PR that touches `validatorKeys/` or these packages):

1. The official EIP-2333 test cases [S10] and EIP-2335 test vectors (scrypt and PBKDF2) [S12]
   run against the `validatorKeys/` module.
2. Cross-check against `ethstaker-deposit-cli` v1.3.0 [S31], pinned by archive sha256
   (`ethstaker_deposit-cli-d8016bc-linux-amd64.tar.gz`,
   `89ecdfd5bb312c723b1feb7e09762be2510fd75df03d91876fad7f247b7238f2`, equal to the release's
   `.sha256` file on 2026-12-06): for a fixed test mnemonic, chain settings from the profile
   (`--devnet_chain_setting`) and both 0x01 and 0x02 credentials, the public keys, withdrawal
   credentials, `deposit_message_root`, `deposit_data_root` and signatures must be equal, and each
   tool must decrypt the other's keystore. Linux CI only; the CLI never ships in the app.
   Since Phase 13 the chain settings are the devnet profile's pins (`genesisForkVersion` and
   `genesisValidatorsRoot`).

**Keystore password (N8).** The app generates a random password per keystore and keeps it with
Electron `safeStorage`; where no OS keychain is available it falls back to a 0600 file and says
so in Settings. Nimbus reads each password from a file in `secrets/` named after the pubkey [S24].
The app writes that file (0600) just before Nimbus starts and removes it once the keymanager API
lists the key as loaded, Nimbus exits, or 3 minutes pass. Every app start also removes a file that
a crash left. The app removes only the file of its own key: another key's file may be the only copy
of its password, so it moves to `hold/` with the keystore. Verified in Phase 12 (2026-12-18, `nimbusKeyLoad.e2e.test.ts`, Nimbus 26.11.2):

- Nimbus reads the file only while it starts. With the file gone, listing the key and reading or
  setting its fee recipient still work, and the key stays loaded.
- A start **without** the file ends with "Unable to load keystore" and exit code 1. So the app
  writes it before **every** spawn, restarts after a crash included, and does not start Nimbus when
  it cannot read the password back.
- On Windows, Nimbus refuses a password file that only inherits the user-only ACL of its folder
  ("File has insecure permissions"). The app sets the ACL on each such file itself, while the file
  is still empty.
- Nimbus loads a `remote_keystore.json` in a key folder **without** any password, whatever key it
  names (measured 2026-12-18, Linux). So the key guard runs before **every** spawn, restarts after a
  crash included, and a key folder that has such a file moves to `hold/`.

On Linux the app also uses the 0600 file (`<userData>/node/validator-password`, which Nimbus never
reads) when Electron reports the `basic_text` backend: that one encrypts with a key every Electron
app knows.

**Backup screen:** the mnemonic once, a 3-word check, "Export slashing protection"
([3.3](#33-safety-against-slashing)), and the message that the mnemonic alone can rebuild the keys.
The mnemonic stays in main for at most 15 minutes and 3 wrong checks, and closing the window drops
it, also when that only hides the window to the tray. JavaScript cannot zero a string, so the app can
only drop it.

**Import existing keys:** EIP-2335 keystore plus password, and an EIP-3076 slashing protection file
[S13]. Without the file, the user must confirm that the key has not signed anywhere for at least
the last 2 epochs, and the guard checks still run. The app encrypts the key again with a random
password, so it never stores the user's own. The key goes to `hold/` and does not run before the
phase 14 checks exist.

### 3.2 Deposit

- **Amount:** exactly 32 CMU (`MIN_ACTIVATION_BALANCE` = 32 000 000 000 gwei [S17]). Top-ups are
  out of scope for 2.0.
- **Contract:** the profile's deposit contract (N12), checked against
  `/eth/v1/config/deposit_contract` of two gateways or the local Nimbus; any difference refuses.
  Since EIP-6110 [S16] the consensus layer takes deposits from execution blocks as requests, so the
  deposit shows as pending soon after inclusion.
- **Withdrawal credentials (N6):** **0x01 to the wallet address by default.** Rewards above 32 CMU
  are swept to the wallet automatically, which matches the "earned" figures of #181/#183/#184.
  **0x02 is an advanced option** behind "Advanced: compounding (0x02)" with this explanation:
  rewards stay in the stake (effective balance up to 2048 [S15]) and leave only through EIP-7002
  partial-withdrawal requests [S14], which cost a fee; 0x02 cannot go back to 0x01 without an exit
  and a new deposit [S8]. The devnet has both kinds (60–63 are 0x02), so the status UI handles both.

**Checks before sending.** The deposit contract checks only the deposit data root; the BLS
signature is checked later by the consensus layer, and a deposit for a new key with a bad signature
is skipped ("Verify the deposit signature (proof of possession) which is not checked by the deposit
contract" [S17]). The 32 CMU would be gone. So the main process checks:

1. `pubkey` equals the keystore's public key.
2. `withdrawal_credentials` equals `0x01 ‖ 11 zero bytes ‖ wallet address` (or `0x02` the same way).
3. `amount` is 32 000 000 000 gwei.
4. `fork_version` equals the profile's genesis fork version.
5. `deposit_message_root` and `deposit_data_root` recomputed (SSZ `hash_tree_root`) equal the
   file's.
6. The BLS signature verifies over the deposit domain with `@chainsafe/blst` (N9 amended).
7. The pubkey is not already on chain (`/eth/v1/beacon/states/head/validators?id=<pubkey>`). A
   deposit for an existing key only adds balance and its withdrawal credentials are ignored [S17]:
   refused in 2.0.

**Warning, before signing:** one screen that says the deposit is irreversible; the 32 CMU are
locked until the validator exits and is withdrawn; the validator must stay online or it loses CMU;
running the same key twice gets it slashed. The user types the amount to confirm. The transaction
goes through the existing wallet signing and approval path, with the decoded fields shown.

**Phase 13 (2026-12-19) adds:**

- The app deposits only for a key that runs here (state `active-here`). An imported, held key cannot
  deposit before the phase 14 checks exist, because its validator would be offline from the start.
- The withdrawal address is the active wallet account, and that account must also sign and pay.
- Check 7 also reads `/eth/v1/beacon/states/head/pending_deposits`: a key that is only queued is not
  in the validator list yet. A server that cannot answer refuses the deposit.
- The renderer's wallet signs. Main then decodes the signed transaction, compares the sender, chain,
  contract, amount and call data with what it prepared, asks once more in a native dialog, repeats
  the contract check and check 7, and only then sends it.
- Main records the deposit (public key and transaction hash) before it broadcasts, so a crash or a
  lost answer never leads to a second deposit.
- The extension popup decodes `deposit(bytes,bytes,bytes,bytes32)` and shows the validator key and
  the withdrawal credentials. Call data that is not the canonical encoding stays raw.

### 3.3 Safety against slashing

- **Doppelganger detection, always on, no toggle, as the last line only** (N10). Nimbus has it on
  by default: it "listens for 2 epochs for attestations from a validator with the same index ...
  before sending an attestation itself" and shuts down with exit code 129 when it finds one
  [S19][S20]. The app never passes `--doppelganger-detection=off`, and a test asserts the argument
  list. Detection is **best-effort**: Nimbus notes that it can miss a duplicate [S20], and on the
  devnet it did (run 3 below). The primary guard is the pre-start liveness check (guard 3 below).
  - **Devnet test, 2026-12-09** [S45]. Each run started validators 56 and 57 on Nimbus 26.11.2
    while the Lighthouse VC still ran them. Nimbus logged "Doppelganger detection active -
    skipping validator duties while observing the network".
    - **Run 1:** 16 sync committee messages 4 s after the start.
    - **Run 2:** 48 sync committee messages and 6 contributions in 72 s.
    - In runs 1 and 2, Nimbus held back attestations, blocks and attestation aggregates, but sent
      **sync committee messages and contributions** from the first slot. Neither kind is
      slashable: the consensus spec has only proposer and attester slashings [S46]. The slashing
      protection database held nothing beyond the imported history, the slashing pools stayed
      empty, and neither key was slashed.
    - **Run 3: detection missed.** Nimbus never saw the duplicate's activity and did not exit
      with 129. When its detection window ended (epoch 2223), it proposed and published the block
      for slot 71183 as validator 56. The Lighthouse VC signed a second block for the same slot.
      Only the Lighthouse beacon node's gossip check refused to publish it ("not gossip verified
      ... Slashable"). That was luck, not a guarantee: the devnet runs no slasher, and on a
      network where both blocks reach other nodes, the proposer can be slashed.
    - Likely cause (**UNVERIFIED**): the devnet has only two consensus nodes, so the duplicate's
      attestations probably never reached the subnets Nimbus listened on. Exit 129 cannot be
      proven on this devnet.
  - **UI and copy rule.** The app never says that a validator in the `doppelganger` state signs
    "nothing" or sends "no signatures". It also never presents detection as a guarantee. Say that
    the validator does not attest or propose yet (the duties that can be slashed); sync committee
    duties may continue.
- **Slashing protection database.** Nimbus imports and exports the EIP-3076 interchange format
  (`nimbus_beacon_node slashingdb import|export` [S22]). The keymanager API's key deletion returns
  the key's slashing protection data in the same format [S32], so "Move validator" can take it while
  Nimbus runs. `slashingdb export --validator=<pubkey>` works while another Nimbus runs on the same
  database, and leaves out a key that never signed, so the app adds an empty entry for it (both
  verified in Phase 12). A key imported without its file has no export: an empty one would claim
  that it never signed. Chain-data actions never move, copy or delete `validators/`, `secrets/`, `hold/` or
  the slashing database.
- **Hard guard: one key never runs in two places from this app.**
  1. The app holds a single-instance lock (`app.requestSingleInstanceLock` in `app/index.ts`), and
     each install has at most one validator (N14).
  2. Before Nimbus starts with a key, the orphan step must have **confirmed** that no older Nimbus
     of ours is alive. If it cannot confirm, the key goes to `hold/` and Nimbus starts without it.
  3. **Pre-start liveness check: the primary guard** (phase 14). Before Nimbus starts with a key,
     the app checks the key's index through **both beacon gateways**, and each must answer every
     read. Three kinds of evidence must all be clear [S33]:
     - attestation rewards (`POST /eth/v1/beacon/rewards/attestations/{epoch}`) for epoch
       `current - 2`: a `source` reward of **0 or more** means the key attested;
     - proposer duties for `current - 2` to `current`: a proposer slot that has a block means the
       key proposed;
     - gossip liveness (`POST /eth/v1/validator/liveness/{epoch}`) for `current - 1` and `current`.
     - **Measured on the devnet, 2026-12-22.** Online validators 0 and 63 had `source` +302876
       and +331270; offline validator 56 had `source` −302525, `target` −561832 and `head` 0. A
       missed head gives 0, so `head` cannot tell them apart. In an inactivity leak a correct
       source vote earns 0, so the rule is `>= 0`, never `> 0`.
     - The gateways keep no older states, so the window is read from the clock epoch. Epochs
       before the key's activation, after its exit, or before this install's own last run are
       skipped.
     - If either gateway shows the key live, the key goes to `hold/` as `blocked` with a red
       alert. If a gateway does not answer, the key goes to `hold/` as `held` (`unchecked`), and
       Nimbus starts without it. A held key returns once the checks have seen 3 consecutive clear
       rewards epochs, all after its last run here and all finalized on both gateways.
     - **Devnet note.** One of the two devnet gateways (Nimbus) lags far behind
       (`execution_optimistic: true`) and refuses proposer duties and liveness. Until it catches
       up, every key on the devnet stays `held` (`unchecked`). This is the fail-closed behaviour
       above; the maintainers own that gateway.
  4. Each key has a state in the store: `active-here`, `held`, `blocked`, `moved-out`, `exited`.
     "Move validator" deletes the key through the keymanager API (or exports with `slashingdb`
     when Nimbus does not run), moves the keystore to `hold/` with its slashing protection data,
     and sets `moved-out`. Then it writes the keystore, encrypted again with a password the user
     types twice (at least 8 characters), and the EIP-3076 file into a folder the user picks,
     never over an existing file. A `moved-out` key is never loaded again in this install unless
     it is re-imported with a slashing file whose highest signed slot and target epoch are at
     least those of the move-out export.
     - **Moving to another machine** needs the old one stopped first. The new machine starts the
       key only after the pre-start check has seen **no liveness for at least 3 finalized epochs**
       since the stop. An imported key waits the same way, and the UI shows the wait instead of
       starting early.
  5. Doppelganger detection is the last line, never the main guard: it missed on the devnet
     (run 3 above).
- The validator state shows in the node-status card and the tray icon at all times. `blocked` is
  red and needs the user's action: "I stopped the other one" sends the key back to `held`, so
  it waits for 3 clear finalized epochs again. Run states: `none`, `waiting-for-sync`,
  `doppelganger` (until the start of epoch `epochOf(synced) + 3`), `active`, `held`, `blocked`,
  `moved-out`, `exited`.

### 3.4 Keymanager API (N11)

- Enabled with `--keymanager` on `127.0.0.1` and its own scanned port; the bearer token comes from
  `keymanager.token` (0600) via `--keymanager-token-file` [S19][S32].
- Only the main process calls it, through a small client with an allowlist of the routes it needs
  (list keystores, delete keystore, get and set fee recipient). No renderer IPC takes a route, a URL
  or a token; renderer IPC takes only enum commands such as `validator:move-out`.
- The token never leaves the main process and is never logged. It is regenerated when the file is
  missing.
- Keys are loaded at Nimbus start from `validators/`; adding a key restarts Nimbus, so doppelganger
  detection always applies to it. Whether Nimbus applies doppelganger detection to keys added at
  runtime through the keymanager API is **UNVERIFIED**, and the design does not depend on it.

### 3.5 Voluntary exit and withdrawal

- **Exit, primary path:** a consensus-layer voluntary exit signed by the validator key in the app's
  `validatorKeys/` module and submitted to `POST /eth/v1/beacon/pool/voluntary_exits` [S33] on the
  local Nimbus and the gateways. No fee. Nimbus's own `deposits exit --validator=<keystore>` [S34]
  is the reference the module is tested against on the devnet. The app warns that the exit is
  irreversible and asks the user to type the validator index.
  (Phase 16) Main reads the validator again, compares the typed index with it, checks the exit age
  and asks in a native dialog before it signs. The signature uses the Capella fork version
  (EIP-7044), pinned in the network profile, and a test compares it byte for byte with the exit of
  the pinned Nimbus. One server that accepts the exit is enough, and sending it again is safe. The
  gateway proxies of the devnet do not pass this route yet, so in light mode no server accepts the
  exit until they do; a synced local Nimbus always can.
- **Exit, fallback:** if the validator keys are lost, an execution-layer exit from the wallet
  (EIP-7002 [S14]). It needs Prague's withdrawal-request contract on the chain: the devnet runs
  every fork up to Fulu from genesis, and the 1912 fork schedule must include it (N12). The app
  offers it when the active account is the validator's withdrawal address, reads the fee from the
  contract, refuses a fee above 0.1 CMU, and sends only the request that main prepared.
- An exit is possible only after `SHARD_COMMITTEE_PERIOD = 256` epochs of activity, and funds
  become withdrawable `MIN_VALIDATOR_WITHDRAWABILITY_DELAY = 256` epochs after the exit epoch [S17].
  The UI states both as times from the profile's slot duration.
- **Withdrawal** is automatic: the sweep pays the balance to the withdrawal address.
- **Status** reuses the #181/#183 validator card and liveness row (pending, active, exiting, exited,
  withdrawable, withdrawn, slashed), with a "Your validator" badge.

### 3.6 Penalties when offline

Shown before the deposit and on the validator card: offline loses about what it would have earned;
not slashable; more loss if the chain stops finalizing for more than 4 epochs [S17]; slashing only
for signing two conflicting messages; at the ejection balance the protocol exits the validator (the
value is read from the beacon spec at runtime).

### 3.7 Keeping the validator online

- **Tray:** while a validator is active, closing the window hides it to the tray (`app/tray.ts`);
  the tray icon shows the validator state. macOS keeps its dock convention instead. A Linux desktop
  without a tray host cannot hide the window; closing there quits, with the question below.
- **Auto-start on login:** `app/loginItem.ts` covers Windows and macOS for packaged builds. Linux
  gets an XDG autostart entry (`~/.config/autostart/cointmu.desktop`) (N16), rewritten at each start
  and when an update renames the AppImage. The validator key card offers auto-start.
- **Sleep:** while the validator is active, `powerSaveBlocker.start('prevent-app-suspension')`; on
  `powerMonitor` `suspend` the app records the time, on `resume` it shows how long the validator was
  offline [S28].
- **Quit:** the A12 confirmation becomes "Quitting stops your validator. It will miss duties until
  you open CointMU again." Tray quit asks the same.
- **App updates** restart Nimbus, and doppelganger detection makes that cost 2 epochs. The update
  prompt says so.

## 4. Explorer block index (N20)

The existing index worker (`src/main/explorerIndex/`) keeps a local SQLite index (`node:sqlite`,
`blocks.sqlite`) in `<userData>/explorer-index/<networkId>/`, schema version 1 (`PRAGMA
user_version`): `blocks (number, hash, parent_hash, timestamp, miner_id)`, `miners`, `miner_days`
with triggers, and `meta` (genesis hash).

### 4.1 Keep the 1.x index

Chain 1912 continues through an in-place merge, so every PoW block a 1.x install indexed stays
valid. The index is **never deleted and never rebuilt from scratch** by 2.0. That needs changes,
because today's indexer deletes the folder in several cases (`blockIndexer.ts`):

| Today                                                                                                                                                                      | 2.0                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unreadable database: `openOrRecreate` deletes the folder (`rmSync`) and starts over                                                                                        | Rename the file to `blocks.sqlite.broken-<time>`, restore the newest backup (4.3) if there is one, otherwise start a new index. Never delete.                          |
| Schema version not 0 or 1: `BlockStoreInvalidError`, then the same delete                                                                                                  | Older version: migrate (4.3). Newer version (a downgrade): leave the file untouched, run without the index, show "The block index was made by a newer CointMU".        |
| Source head below the index tip: `rewind` from the head; if the head is more than `MAX_REORG_DEPTH` (128) below the tip, no common block is found and the index is rebuilt | Wait. A syncing local geth or a lagging gateway is behind, not reorged. Rewind only when the source is synced and reports a different hash at a height the index has.  |
| Different genesis hash: rebuild                                                                                                                                            | Profiles keep networks apart (4.2), so this means a broken source: stop indexing, keep the index, report it.                                                           |
| No common block within 128 blocks of the tip: rebuild                                                                                                                      | Post-merge, blocks below the finalized block cannot reorg. Rewind at most to the finalized block; deeper disagreement stops indexing and is reported, the index stays. |

### 4.2 One index per network profile

The folder is named after the profile, not the chain ID: `explorer-index/mainnet/`,
`explorer-index/devnet/` (each inside its own profile's userData folder). At start, before the
worker opens anything:

- If `explorer-index/1912/` exists and `explorer-index/mainnet/` does not, rename it (one
  `fs.rename` in the same folder, atomic on the same volume).
- In the devnet userData folder, an `explorer-index/1912/` left by a #180 dev session (it holds
  devnet blocks under the old name) is renamed to `explorer-index/devnet/` the same way.
- If both names exist, keep the profile-named one, and leave the old one alone, reported once.

The stored genesis hash still guards against a mix-up.

### 4.3 Schema version 2

Added in one migration from version 1 (existing rows unchanged):

| Change                                                                                                                                                          | For                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `blocks.slot INTEGER NULL`                                                                                                                                      | post-merge blocks: `(timestamp − beaconGenesisTime) / slot duration` from the profile (N12); no beacon call                             |
| `blocks.difficulty TEXT NULL`, `blocks.nonce BLOB NULL`                                                                                                         | pre-merge blocks indexed from now on; rows from 1.x keep NULL (O3)                                                                      |
| `withdrawals (block_number, idx, validator_index, address, amount_gwei, PRIMARY KEY (block_number, idx)) WITHOUT ROWID`, with a delete trigger tied to `blocks` | post-merge withdrawals                                                                                                                  |
| `meta` keys `finalizedNumber` (updated from `eth_getBlockByNumber("finalized")`) and `mergeBlockNumber`                                                         | the finalized marker: every row at or below it is final; and where PoS starts                                                           |
| `miner_id`, `miners`, `miner_days` unchanged (names kept in 2.0, #211)                                                                                          | the header's coinbase field is the miner before the merge and the fee recipient after it; the UI already labels it fee recipient (#185) |
| `meta` key `lightBackfillFloor`                                                                                                                                 | the 7-day floor (4.4) set when light mode seeds an empty index, so a restart does not backfill past it                                  |

v1 stored no nonce or difficulty, so there is nothing PoW-specific to carry over besides the coinbase
already in `miner_id`.

Migration steps, in the worker before indexing starts:

1. `PRAGMA wal_checkpoint(TRUNCATE)`, then `VACUUM INTO 'blocks.v1.backup.sqlite'` [S35], a
   consistent copy of the v1 file. If the backup fails (for example the disk is full), stop: no
   migration and no indexing, with a message.
2. `BEGIN IMMEDIATE`; the `ALTER TABLE` and `CREATE` statements; `PRAGMA user_version = 2`;
   `COMMIT`. Any error rolls back to version 1.
3. Run the existing contiguity check. On failure, restore the backup and stop indexing.
4. Keep the backup until the next start after a successful migration, then delete it.

Repeating it is safe: at version 2 the migration does nothing, and a crash during step 2 leaves
version 1 and the backup, so the next start runs it again. Two details were **UNVERIFIED** until
Phase 6 and are now tested (`blockStoreSchema.test.ts`) and checked in Electron 45.4.1 (SQLite
3.54.1): `PRAGMA user_version` inside the transaction rolls back with it [S35], and `VACUUM INTO`
works through `node:sqlite`. `VACUUM INTO` refuses an existing target, so a backup left by a
crashed attempt is replaced (the file is still version 1 then). The journal mode switches to WAL
only after the migration, so a failed backup leaves the file byte for byte as it was.

### 4.4 Data source and backfill

- **Full mode:** the local geth, through the same `nodeHttpUrl` path. geth 1.17.11 keeps all chain
  history by default (`HistoryMode: KeepAll` [S36]), so backfill toward genesis works locally as it
  does today.
- **Light mode:** the gateway RPC through the `EndpointSelector`, incrementally from the last
  indexed block.
- **First backfill cap (N13):** only when the index is empty (a new install, or a new profile) and
  only in light mode, the worker seeds at the head and backfills to `head − 7 days` (by block
  timestamp, `LIGHT_FIRST_BACKFILL_SECONDS = 604_800`), then stops going back. A 1.x index is not
  empty: it continues forward from its tip, however old the tip is, and its older blocks stay.
  Switching to full mode lets the backfill continue toward genesis from the local geth.
- The token scanner (`tokens/tokenScanner.ts`) follows the same rule: first scan capped to 7 days
  in light mode, incremental from its last scanned block afterwards.

### 4.5 Future work, not in 2.0

Batch-size tuning per source, index compaction and a `VACUUM` schedule, pruning old `miner_days`,
re-reading nonce and difficulty for 1.x rows (O3), and a server-side index for light clients.

## 5. Delegation

Stays a mock until the pool contracts are implemented and deployed. The pool validators run on the
CointMU servers (N1).

- **Integration point:** the `StakingPoolService` interface in
  `src/renderer/src/entities/staking-pool/api/staking-pool.service.ts`. The UI talks only to it.
  `staking-pool.instance.ts` is the single line that picks the implementation; today it is
  `MockStakingPoolService`.
- **Shape source:** `staking-pool.types.ts` mirrors the delegator-facing part of `IStakingPool` and
  `IStakingPoolRegistry` from Cointmu-ORG/CointMU-Contracts PR #1 (`c55b27f`).
- **When contracts ship:**
  1. Add `@cointmu/contracts-abi` at an exact version. The package is **UNVERIFIED**: the `cointmu`
     npm org has to exist and the package has to be published first.
  2. A `ContractStakingPoolService` implements the interface with ethers `Contract`. Reads go
     through the main-process RPC path (gateways in light mode, the local geth in full mode); writes
     are signed by the wallet through the existing approval path.
  3. The registry address comes from `profile.stakingPoolRegistry`; `null` keeps the mock (devnet)
     or hides delegation (mainnet).
  4. A test checks that every ABI function the TS types mirror exists with the same inputs and
     outputs, so a breaking ABI version fails CI.

## 6. Updates (N15)

Full nodes and validators must run client versions that know every scheduled fork; a client that
does not stops following the chain and its validator goes offline. Clients arrive only through app
releases (`pins.json`, N19), so **an app update is a client update**.

1. **Fork-schedule check.** `pins.json` lists the forks each pinned client version supports. The
   app reads the fork schedule from the profile's pinned `chainConfig` (N12) and from
   `/eth/v1/config/fork_schedule` of the gateways or the local Nimbus. If a fork is scheduled that
   the pinned geth or Nimbus does not support:
   - **Full mode refuses to start**, with "This version of CointMU can't run a full node past the
     {fork} upgrade at epoch {N} (about {date}). Update CointMU to use full node mode." Light mode
     keeps working.
   - **A running full node or validator is never stopped by the app.** It gets a non-dismissable
     banner with the countdown, and a desktop notification once per app run (phase 17). The check
     repeats every 5 minutes. The local Nimbus is not asked: it runs the same pinned `chainConfig`.
2. **Signed feed notice.** A new item type in the signed announcement feed (verified by
   `verifySignedFeed`): `mandatory-update` with `minAppVersion`, `profile` and `deadline`. It shows
   the same banner, in light mode too. The link goes only to the fixed release page
   (`isAllowedReleasePageUrl`), never to a URL from the feed. The publisher side is a CointMU-Bot
   PR; the item's format is in the phase 17 plan.
3. The normal updater (`app/updater.ts`) delivers the release; macOS builds that are not notarized
   stay notify-only.

Risks: the feed is reachable only where the telemetry server is (campus or ZeroTier), so off campus
only check 1 works; a stolen feed key can only show a false notice that links to the real release
page; users who ignore the notice go offline at the fork; a release with a broken client reaches
every full node, so the node and validator code of each release candidate passes the devnet soak
([7.2](#72-test-plan), [9.4](#94-release-decisions-2026-12-25)) and ships as a prerelease first.

## 7. Security and tests

### 7.1 Threat model

| Asset or surface    | Threat                                                              | Mitigation                                                                                                                                                                                         |
| ------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wallet mnemonic     | Leaks into validator code                                           | Separate validator mnemonic (N7); validator code receives the wallet **address** only.                                                                                                             |
| Validator mnemonic  | Stored or logged                                                    | Shown once; held in main-process memory only during generation; never written or logged; telemetry redaction gains tests for mnemonics and BLS keys.                                               |
| Validator keystores | Read by another local user or malware                               | EIP-2335 encryption; 0700/0600 (user-only ACLs on Windows); password in `safeStorage` (N8), password file present only while Nimbus loads keys.                                                    |
| Double signing      | Same key in two places                                              | [3.3](#33-safety-against-slashing): single instance, one validator, confirmed orphan stop, liveness pre-check, key states, `hold/`, doppelganger.                                                  |
| Key libraries       | Bug or supply-chain attack in a key or BLS package                  | Exact versions with lockfile integrity; EIP vectors and the `ethstaker-deposit-cli` cross-check in CI; the public key is recomputed and the keystore decrypted before use; bumps are reviewed PRs. |
| Deposit             | Wrong contract, wrong credentials, bad signature, phishing calldata | Profile constant cross-checked with two sources; checks 1–7; decoded fields in the approval view.                                                                                                  |
| Renderer            | XSS reaches node control or keys                                    | Unchanged `sandbox`, `contextIsolation`, no node integration; validator IPC takes enum commands only; no path, URL, token or argument goes from renderer to a spawn or an HTTP call.               |
| IPC                 | A compromised renderer asks main to exit a validator or deposit     | Exit, move-out and deposit need a main-process confirmation dialog plus the wallet approval.                                                                                                       |
| Localhost ports     | Local processes or web pages call engine, REST or keymanager APIs   | 127.0.0.1 only; engine API needs the JWT; keymanager needs the token; REST without `--rest-allow-origin`, so browsers' CORS blocks web pages; REST exposes no key operations.                      |
| Gateways            | Fake data, censorship, chain swap, TLS interception                 | Fixed profiles; SPKI pins on internal endpoints; chain, genesis root and deposit contract checks; signing with the profile chain ID; cross-check (N5).                                             |
| Checkpoint sync     | A gateway serves a fake state                                       | Two gateways must agree on the root; Nimbus verifies the state with its light client (`--trusted-block-root`).                                                                                     |
| Downloaded binaries | Tampered download or cache                                          | Exact pinned sha256 at download and before each spawn; PGP, signed tag and SHA512 checked in CI when pins change; mac geth reproducible on two runners.                                            |
| Update channel      | Malicious update, fake notice, silent staleness                     | electron-updater checks as today; notices link only to the release page; weekly pin check opens PRs or issues.                                                                                     |
| Explorer index      | Data loss during migration                                          | Backup with `VACUUM INTO` before migrating; one transaction; never deleted.                                                                                                                        |
| Telemetry           | Leaks pubkeys, paths, addresses                                     | Existing sanitizer; new tests for BLS pubkeys and validator indices.                                                                                                                               |

### 7.2 Test plan

**Unit (vitest, every PR):** profiles (packaged ignores env, QA flag, endpoint kinds and pins),
endpoint selector (health rules, failover, backoff, chain check before first call, off-campus
classification), cross-check mismatch, store migration `mining.lowPriority` → `node.lowPriority` on
the 1.6.18, 1.7.1 and 1.10.0 fixtures with wallet keys deep-equal, `pins.json` verification
(mismatch deletes and refuses), fork-schedule check, argument builders (doppelganger never off,
loopback addresses), PID matchers, validator state machine, `validatorKeys/` against EIP-2333 and
EIP-2335 vectors, deposit checks 1–7 with wrong fork version, credentials and signature, keymanager
client allowlist, explorer index: folder rename, v1 → v2 migration on a real 1.x fixture (rows
deep-equal after), crash mid-migration, repeat run, newer version left untouched, head-below-tip
waits instead of rebuilding, light-mode first backfill cap.

**Integration (CI, Linux):** the pinned geth and Nimbus on a throwaway local devnet inside CI (not
the devnet host): start and stop order, crash restart, exit-129 handling with a forced duplicate,
orphan stop, port binding (nothing but P2P on non-loopback), keymanager token required. A CI-only
cross-check of `validatorKeys/` against the pinned `ethstaker-deposit-cli` ([3.1](#31-keys)).

**End to end on the devnet host** (after the CointMU-Node interop PR, [2.7](#27-devnet-interop-plan-a-nimbus-node-on-devnet-19129);
the app is the only writer, through normal transactions): light mode and the gateway-down UI;
full mode with checkpoint sync and light ↔ full switching; a new validator from mnemonic to
deposit, activation, attesting, doppelganger on restart, liveness block while the key runs on
another client, move-out and import, exit, withdrawal; the 1.x index fixture migrated and extended
past the merge.

**Soak** (48 hours, a condition for the relaunch of chain 1912; decision R1 in
[9.4](#94-release-decisions-2026-12-25)): one validator, run by the app in full mode on an Ubuntu
machine that is not the devnet host, against the devnet. It also gives the resource numbers of
[2.5](#25-resources-and-laptops).

- Before the start: a QA build of the chosen commit (`MAIN_VITE_QA_DEVNET=1` with the devnet
  gateways), the validator screens opened once in the running app, the key created and 32 devnet CMU
  deposited, the devnet gateways in sync, sleep turned off, and disk, RAM and bandwidth logged.
- The 48 hours start when the validator attests. They end with the validator still attesting, no
  crash, no unexplained missed attestations, and geth and Nimbus in sync.
- The soak keeps running afterwards, and findings are fixed as they come.

**Per platform** (Linux AppImage and deb, Windows x64, macOS arm64): binary download and checks,
full mode, validator, sleep and resume, login auto-start (XDG on Linux), quit confirmation, tray.
Whether the downloaded Nimbus and CI-built geth start on macOS without Gatekeeper prompts is
**UNVERIFIED** and checked here.

## 8. Implementation phases

Small PRs into `MainPoS` (plus one in CointMU-Node), in order. Estimates are engineer-days
including tests and review fixes.

| #   | PR                                                                                                                                                                                           | Depends on                      | Estimate |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------- |
| 0   | This design doc                                                                                                                                                                              | –                               | done     |
| 1   | `network/` profiles with endpoint kinds and pins, QA-only devnet flag, pinned `chainConfig` (placeholder files until CointMU-Node ships them)                                                | 0                               | 2–3      |
| 2   | `EndpointSelector` on the pinned session: probes, failover, backoff, chain check on connect, gateway-down and off-campus UI                                                                  | 1                               | 3–4      |
| 3   | Light mode default: no geth at start, genesis init and bundled geth removed, `node.lowPriority` migration, A12, token-scan first-backfill cap, supply removed, 1.x chain data deletion offer | 2                               | 3–4      |
| 4   | Beacon for every profile: beacon IPC outside devnet, staking view and dashboard tiles from gateways                                                                                          | 2                               | 2        |
| 5   | Cross-check (finalized, sends) and two-gateway broadcast                                                                                                                                     | 2                               | 2        |
| 6   | Explorer index: per-profile folders, v2 migration with backup, no-delete rules, finalized marker, light first-backfill cap, source switch                                                    | 2                               | 4–5      |
| 7   | `pins.json`, downloader with cache and checks, macOS geth 1.17.11 CI build published as a release asset                                                                                      | 0                               | 4–5      |
| 8   | Weekly `node-pins.yml` workflow                                                                                                                                                              | 7                               | 1–2      |
| N   | **CointMU-Node:** Nimbus on devnet 19129, interop and key-move checks ([2.7](#27-devnet-interop-plan-a-nimbus-node-on-devnet-19129))                                                         | 0                               | 2–3      |
| 9   | Process manager: two PID files and matchers, orphan stop order, port scan for Nimbus, `node-supervisor` with a Nimbus readiness rule                                                         | 7                               | 3–4      |
| 10  | Full mode: geth PoS args and the 1912 genesis from CointMU-Node, Nimbus with checkpoint sync, readiness, start and stop, light ↔ full, fork-schedule refusal                                 | 9, N, CointMU-Node chain config | 5–7      |
| 11  | `validatorKeys/` on the pinned ChainSafe and Lodestar packages, domain glue, EIP vectors, deposit-cli cross-check, `blst` load check per platform                                            | 0                               | 4–6      |
| 12  | Validator keys UI: mnemonic, backup, import with EIP-3076, `safeStorage` password, keymanager client                                                                                         | 10, 11                          | 4–5      |
| 13  | Deposit flow with checks 1–7, 0x01 default and 0x02 advanced, warning, approval view                                                                                                         | 11, 12                          | 3        |
| 14  | Validator lifecycle and guards: state machine, exit 129, `hold/`, liveness pre-check, key states, move-out through the keymanager API                                                        | 12                              | 4–5      |
| 15  | Online keeping: tray, XDG autostart, power blocker, sleep report, quit text                                                                                                                  | 14                              | 2–3      |
| 16  | Exit and withdrawal (signed in `validatorKeys/`, EL fallback), "Your validator" on the #181/#183 card                                                                                        | 14                              | 2–3      |
| 17  | Update notices: fork-schedule banner, `mandatory-update` feed item (and the CointMU-Bot publisher PR)                                                                                        | 4, 10                           | 2–3      |
| 18  | Delegation: `ContractStakingPoolService` and the ABI shape test                                                                                                                              | contracts deployed, npm package | 3–4      |
| 19  | End to end on the devnet per platform, 48-hour soak, release checklist, README                                                                                                               | 1–17, N                         | 5–7      |

Total without 18: about 56–74 engineer-days (CointMU-Node PR included). Phases 1–6 (light mode and
the index) ship and get tested before any full-node work; 7–8, N and 11 can run in parallel with
them.

## 9. Decisions

### 9.1 Maintainer decisions, 2026-12-06

| #   | Decision                                                                                                                                                                                                                                                                                       | Applied in    |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| N1  | Ethereum's model: the 6 servers are validators (pool, Lighthouse) and gateways (RPC, beacon API, checkpoint state); full mode uses P2P. Users may only delegate (light) or solo-validate (full) on every PC. The app runs Nimbus, the servers Lighthouse. Devnet interop plan in CointMU-Node. | 0, 2, 3, 2.7  |
| N2  | macOS geth 1.17.11 built in CI from the pinned tag, the #167 pattern.                                                                                                                                                                                                                          | 2.1           |
| N3  | Public releases mainnet only; devnet only in internal QA builds.                                                                                                                                                                                                                               | 1.1           |
| N4  | Internal and public endpoint kinds; only internal ones (SPKI-pinned) filled in now; going public is a profile change. The UI explains off-campus and suggests ZeroTier or full mode.                                                                                                           | 1.1, 1.4      |
| N5  | Cross-check on for sends and the finalized check.                                                                                                                                                                                                                                              | 1.3           |
| N6  | 0x01 to the wallet by default; 0x02 as an advanced option.                                                                                                                                                                                                                                     | 3.2           |
| N7  | Separate validator mnemonic.                                                                                                                                                                                                                                                                   | 3.1           |
| N8  | `safeStorage`, with a 0600 file fallback.                                                                                                                                                                                                                                                      | 3.1           |
| N9  | BLS check of the deposit signature. Amended on 2026-12-06 by O1: done with `@chainsafe/blst`, so `@noble/curves` is not added.                                                                                                                                                                 | 3.1, 3.2      |
| N10 | Doppelganger detection always on, no toggle, as the last line only: it is best-effort and missed a live duplicate on the devnet (2026-12-09). The primary guard is the pre-start liveness check through at least 2 beacon gateways (3.3).                                                      | 3.3           |
| N11 | Keymanager API on 127.0.0.1 only with a 0600 token file, used only by main.                                                                                                                                                                                                                    | 2.3, 3.4      |
| N12 | CointMU-Node owns the chain parameters (`config.yaml`, `genesis.ssz`, ENRs, deposit contract, fork schedule); the app bundles a copy pinned by sha256.                                                                                                                                         | 1.1, 2.3      |
| N13 | Gateways serve finalized state for checkpoint sync with a rate limit; light clients cap the first explorer and token backfill to 7 days, then incremental; no supply figure in light mode.                                                                                                     | 1.5, 2.4, 4.4 |
| N14 | One validator per install in 2.0.                                                                                                                                                                                                                                                              | 3             |
| N15 | Fork-schedule check plus a `mandatory-update` feed item; the app never stops a validator for an update; full mode refuses to start when the pinned client is too old for a scheduled fork.                                                                                                     | 6             |
| N16 | XDG autostart on Linux; NAT off by default (`--nat none` for geth, `--nat=none` for Nimbus).                                                                                                                                                                                                   | 2.3, 3.7      |
| N17 | Fee recipient = wallet address; no external builders.                                                                                                                                                                                                                                          | 2.3           |
| N18 | Offer deletion of the 1.x chain data like the DAG files; not the explorer index.                                                                                                                                                                                                               | 1.5           |
| N19 | geth and Nimbus not in the installer; downloaded on first use, exact pinned versions, verified, cached; a weekly workflow opens bump PRs or issues.                                                                                                                                            | 2.2           |
| N20 | Keep and migrate the explorer index: valid PoW blocks stay, versioned schema with PoS fields, safe repeatable migration, one index per profile, local geth or gateway source, incremental; optimization later.                                                                                 | 4             |
| O1  | Key generation with pinned production libraries (`@chainsafe/bls-keygen`, `@chainsafe/bls-keystore`, `@chainsafe/blst`, `@lodestar/types`), not our own crypto; CI keeps the EIP vectors and the pinned `ethstaker-deposit-cli` cross-check.                                                   | 3.1, 7.1, 8   |

### 9.2 Follow-up questions

These came out of applying N1 and N20 (O1 is decided, see 9.1). Each has a recommendation; the
phases assume it.

- **O2. What "PGP + sha256 before use" means for Nimbus.** Nimbus signs its git tag but not its
  binaries; it publishes SHA512 sums in the release notes. Recommendation: CI checks the signed tag
  and the SHA512 sums when a pin changes, and the app checks the pinned sha256 at download and
  before every spawn.
- **O3. Nonce and difficulty for 1.x rows.** The v1 index never stored them. Recommendation: add the
  columns, fill them for blocks indexed from now on, and leave 1.x rows NULL rather than re-read
  them (a re-read is close to the rebuild N20 rules out).
- **O4. Hosting the CI-built macOS geth.** As an asset of the CointMU App GitHub release, pinned by
  sha256 (recommended).
- **O5. Nimbus validator inside the beacon node** (recommended, Nimbus's default and advice
  [S23]) instead of the separate `nimbus_validator_client`.

### 9.3 Phase 1 decisions, 2026-12-06

Starting Phase 1 surfaced four gaps between 1.1 and the code. The maintainers chose:

| #   | Gap                                                                                   | Decision                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | The repository is public, so internal gateway addresses and pins cannot be in source. | The profile code holds the structure; each profile's gateway list (id, kind, origins, pins) is a JSON build-time variable (`MAIN_VITE_MAINNET_GATEWAYS`, `MAIN_VITE_DEVNET_GATEWAYS`) set from repository variables, as telemetry does. Empty for now. |
| P2  | The devnet serves plain HTTP, but `internal` endpoints need SPKI pins.                | Unpackaged dev runs keep #180's HTTP variables. QA builds need TLS and pins: the devnet proxy gets a self-signed certificate in a CointMU-Node PR; until then the devnet gateway list stays empty.                                                     |
| P3  | 1.1 does not say how a QA build picks devnet.                                         | A build with `MAIN_VITE_QA_DEVNET=1` runs only the devnet profile, in its `-devnet` userData folder. No runtime switch. Until Phase 2 routes gateways through the pinned session, such a build refuses to start.                                       |
| P4  | The devnet `reset.sh` regenerates genesis, which changes the pinned files.            | The devnet is pinned like mainnet (placeholders now); every devnet reset needs a PR that updates the files and pins, and a new QA build.                                                                                                               |

### 9.4 Release decisions, 2026-12-25

- **R1. Soak.** 48 hours instead of 7 days, and still a condition for the relaunch of chain 1912. A
  change to node or validator code after the start restarts the 48 hours, and so does a new pinned
  version of geth or Nimbus. The version number, the final 1912 chain config, pins and the gateway
  list do not. Latest start: Jan 3, 2027, 10:00 WIB, for the go/no-go on Jan 5, 10:00 WIB. Planned
  start: Dec 29, 2026, so that a restart still fits.
- **R2. Beta.** Running a validator from the app ships in 2.0, marked beta with a warning.
- **R3. Delegation.** Phase 18 is not a condition for 2.0.

## 10. Sources

All checked on 2026-12-06.

- [S1] geth v1.17.11 release, 2026-12-03: https://github.com/ethereum/go-ethereum/releases/tag/v1.17.11
- [S2] geth downloads page (builder keys; "Mac users should get their builds from Homebrew or compile themselves"): https://geth.ethereum.org/downloads
- [S3] Official geth build store listings: https://gethstore.blob.core.windows.net/builds?restype=container&comp=list&prefix=geth-linux-amd64-1.17.11 , `…prefix=geth-windows-amd64-1.17.11`, `…prefix=geth-darwin-arm64` (latest stable 1.15.6)
- [S4] Lighthouse v8.3.3 release (no Windows asset): https://github.com/sigp/lighthouse/releases/tag/v8.3.3
- [S5] Lighthouse v8.0.0 release notes, "the last Lighthouse release supporting Windows": https://github.com/sigp/lighthouse/releases/tag/v8.0.0
- [S6] Lighthouse v8.1.0 notes ("Remove Windows CI jobs (#8362)"): https://github.com/sigp/lighthouse/releases/tag/v8.1.0 ; open issue "Regular panic crash on Windows": https://github.com/sigp/lighthouse/issues/6467
- [S7] Lighthouse book v8.3.3, slashing protection export: https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/validator_slashing_protection.md
- [S8] Lighthouse book v8.3.3, consolidation (0x02 one-way): https://github.com/sigp/lighthouse/blob/v8.3.3/book/src/validator_consolidation.md
- [S9] geth v1.17.11 flags: https://github.com/ethereum/go-ethereum/blob/v1.17.11/cmd/utils/flags.go
- [S10] EIP-2333, BLS12-381 key generation: https://eips.ethereum.org/EIPS/eip-2333
- [S11] EIP-2334, BLS12-381 deterministic account hierarchy: https://eips.ethereum.org/EIPS/eip-2334
- [S12] EIP-2335, BLS12-381 keystore: https://eips.ethereum.org/EIPS/eip-2335
- [S13] EIP-3076, slashing protection interchange format: https://eips.ethereum.org/EIPS/eip-3076
- [S14] EIP-7002, execution layer triggerable withdrawals: https://eips.ethereum.org/EIPS/eip-7002
- [S15] EIP-7251, increase the MAX_EFFECTIVE_BALANCE: https://eips.ethereum.org/EIPS/eip-7251
- [S16] EIP-6110, supply validator deposits on chain: https://eips.ethereum.org/EIPS/eip-6110
- [S17] Consensus specs: phase0 constants (`MIN_EPOCHS_TO_INACTIVITY_PENALTY`, `SHARD_COMMITTEE_PERIOD`, `MIN_VALIDATOR_WITHDRAWABILITY_DELAY`) https://github.com/ethereum/consensus-specs/blob/master/specs/phase0/beacon-chain.md ; Electra (`MIN_ACTIVATION_BALANCE`, `apply_pending_deposit`, `process_deposit_request`, signature "not checked by the deposit contract") https://github.com/ethereum/consensus-specs/blob/master/specs/electra/beacon-chain.md
- [S18] Nimbus v26.11.2 release, 2026-12-01 (assets for Linux, Windows, macOS arm64; SHA512 sums; urgency): https://github.com/status-im/nimbus-eth2/releases/tag/v26.11.2 ; signed tag object: https://api.github.com/repos/status-im/nimbus-eth2/git/tags/ac9323d58516e942930c9f05fac2bb8edcd90e13
- [S19] Nimbus book v26.11.2, command line options (`--network`, `--el`, `--jwt-secret`, ports, `--nat`, `--external-beacon-api-url`, `--trusted-block-root`, `--rest*`, `--keymanager*`, `--doppelganger-detection`, `--suggested-fee-recipient`, `--payload-builder`): https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/options.md
- [S20] Nimbus book, doppelganger detection (on by default, exit code 129): https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/doppelganger-detection.md
- [S21] Nimbus book, trusted node sync (light-client verification, backfill): https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/trusted-node-sync.md
- [S22] Nimbus book, migration (`slashingdb export`/`import`, EIP-3076) and key generation pointer: https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/migration.md , https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/more-keys.md
- [S23] Nimbus book, separate validator client (integrated by default; slashing warning): https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/validator-client.md
- [S24] Nimbus book, data directory (`secrets` files per pubkey; 0700/0600 and Windows ACLs): https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/data-dir.md
- [S25] Nimbus book, checksums: https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/checksums.md
- [S26] Nimbus book, system requirements: https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/hardware.md
- [S27] Nimbus Docker image `statusim/nimbus-eth2:multiarch-v26.11.2` (published 2026-12-01): https://hub.docker.com/r/statusim/nimbus-eth2/tags ; Nimbus book, Docker: https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/docker.md
- [S28] Electron `powerSaveBlocker` and `powerMonitor`: https://github.com/electron/electron/blob/main/docs/api/power-save-blocker.md , https://github.com/electron/electron/blob/main/docs/api/power-monitor.md
- [S29] Nimbus v26.11.2 source: custom network files (`config.yaml`, `genesis.ssz`, `bootstrap_nodes.yaml`, `boot_enr.yaml`) https://github.com/status-im/nimbus-eth2/blob/v26.11.2/beacon_chain/networking/network_metadata.nim ; `SLOT_DURATION_MS` https://github.com/status-im/nimbus-eth2/blob/v26.11.2/beacon_chain/spec/presets.nim
- [S30] ethers v6 `Mnemonic`: https://docs.ethers.org/v6/api/wallet/#Mnemonic
- [S31] ethstaker-deposit-cli v1.3.0 release (binaries for Linux, Windows, macOS) and `existing-mnemonic` options (`--devnet_chain_setting`, `--compounding`, `--mnemonic`): https://github.com/eth-educators/ethstaker-deposit-cli/releases/tag/v1.3.0 , https://github.com/eth-educators/ethstaker-deposit-cli/blob/v1.3.0/docs/src/existing_mnemonic.md
- [S32] Keymanager API specification (bearer token; deleting a keystore returns its EIP-3076 slashing protection data): https://ethereum.github.io/keymanager-APIs/ ; Nimbus book, Keymanager API: https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/keymanager-api.md
- [S33] Beacon API specification (genesis, syncing, deposit contract, finality checkpoints, liveness, voluntary exit pool, fork schedule): https://ethereum.github.io/beacon-APIs/
- [S34] Nimbus book, voluntary exit (`deposits exit`): https://github.com/status-im/nimbus-eth2/blob/v26.11.2/docs/the_nimbus_book/src/voluntary-exit.md
- [S35] SQLite `VACUUM INTO` and `PRAGMA user_version`: https://www.sqlite.org/lang_vacuum.html#vacuuminto , https://www.sqlite.org/pragma.html#pragma_user_version
- [S36] geth v1.17.11 defaults (`HistoryMode: KeepAll`): https://github.com/ethereum/go-ethereum/blob/v1.17.11/eth/ethconfig/config.go
- [S37] GitHub Docs, events triggered by `GITHUB_TOKEN` do not start new workflow runs: https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication#using-the-github_token-in-a-workflow
- [S38] `@chainsafe/bls-keygen` 0.4.0 (npm metadata, README with EIP-2333/2334 API) and `@chainsafe/bls-hd-key` 0.3.0: https://www.npmjs.com/package/@chainsafe/bls-keygen , https://github.com/ChainSafe/bls-keygen , https://github.com/ChainSafe/bls-hd-key
- [S39] `@chainsafe/bls-keystore` 3.1.0 (npm metadata; `create()` signature and PBKDF2 default in `src/functional.ts`, scrypt module in `src/kdf/scrypt.ts`, EIP-2335 vectors in `test/vectors`): https://www.npmjs.com/package/@chainsafe/bls-keystore , https://github.com/ChainSafe/bls-keystore
- [S40] `@chainsafe/blst` 2.2.0 (npm metadata with Node-API platform packages; README): https://www.npmjs.com/package/@chainsafe/blst , https://github.com/ChainSafe/blst-ts
- [S41] Lodestar v2.0.0 release (2026-11-30) and `packages/cli/package.json` at `v2.0.0` (bls-keygen ^0.4.0, bls-keystore ^3.1.0); `packages/beacon-node/package.json` at `v1.46.0` (has `@chainsafe/blst`) and `v1.47.0` (does not); `@lodestar/native` 2.0.0 platform packages (no Windows): https://github.com/ChainSafe/lodestar/releases/tag/v2.0.0 , https://github.com/ChainSafe/lodestar/blob/v2.0.0/packages/cli/package.json , https://www.npmjs.com/package/@lodestar/native
- [S42] `@lodestar/types` 2.0.0 (`DepositMessage`, `DepositData`, `ForkData`, `SigningData` in `src/phase0/sszTypes.ts`) and `@chainsafe/ssz` 1.9.3: https://github.com/ChainSafe/lodestar/blob/v2.0.0/packages/types/src/phase0/sszTypes.ts , https://www.npmjs.com/package/@chainsafe/ssz
- [S43] supranational `blst` README (NCC Group audit, January 2021; Galois formal verification ongoing): https://github.com/supranational/blst
- [S44] `ethereum-cryptography` README (audited noble and scure dependencies; Cure53 audit of the hashing libraries, 2022-01-05) and `@scure/bip39` README: https://github.com/ethereum/js-ethereum-cryptography , https://github.com/paulmillr/scure-bip39
- [S45] CointMU-Node devnet doppelganger test, 2026-12-09: Nimbus v26.11.2 (image `statusim/nimbus-eth2:multiarch-v26.11.2`) started with validators 56 and 57 while the Lighthouse v8.3.3 VC still ran them; Nimbus logs, its `slashingdb export` compared with the imported EIP-3076 history, the beacon API slashing pools and validator status (`devnet/scripts/doppelganger-test.sh`, private repository)
- [S46] Consensus specs, phase0 beacon chain: the only slashing operations are `ProposerSlashing` and `AttesterSlashing` (Altair's sync committee adds none): https://github.com/ethereum/consensus-specs/blob/dev/specs/phase0/beacon-chain.md#proposer-slashings , https://github.com/ethereum/consensus-specs/blob/dev/specs/altair/beacon-chain.md
