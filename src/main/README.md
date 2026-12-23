# src/main

Electron main process (Node context). One folder per domain; there is no `services/` or `utils/` catch-all.

| Folder           | What lives here                                                                                                   | What does NOT go here                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `app/`           | Entry point (`index.ts`), bootstrap order, window, session, system info, updater, app-level fs helpers            | Domain logic (geth, wallet); it only wires domains together                |
| `geth/process/`  | Spawning and stopping geth: args, init, ports, IPC endpoint, network config/genesis, supervisor, watcher, orphans | Recovery decisions, RPC calls, bootnode selection                          |
| `geth/bootnode/` | Bootnode parsing, the bootnode setting, and the watcher that applies it                                           | Peer health (that is `geth/recovery/peerWatchdog`), generic network config |
| `geth/recovery/` | Classifying geth failures, parsing its log, quarantining chaindata, recovery path guards, the peer watchdog       | Spawning geth (call into `geth/process/`), UI dialogs                      |
| `geth/rpc/`      | Talking to the running node: JSON-RPC over HTTP and the geth IPC client                                           | Method allowlists (`security/`), domain logic built on top of RPC          |
| `store/`         | The electron-store instance, settings migrations, and their fixtures                                              | Reading or interpreting individual settings for a feature                  |
| `wallet/`        | Wallet secret encryption (scrypt) and the account activity scanner                                                | New wallet IPC handlers (`ipc/walletIpc.ts`), RPC plumbing (`geth/rpc/`)   |
| `mining/`        | Leftover 1.x mining data: finding and deleting the ethash DAG files                                               | Starting or stopping geth itself (`geth/process/`)                         |
| `extension/`     | The browser-extension bridge: sync server, pairing, bridge RPC                                                    | Origin and RPC allowlist rules (`security/`)                               |
| `explorerIndex/` | The explorer block index and its worker thread (`indexWorker.ts` is a separate build entry)                       | Explorer IPC handlers (`ipc/explorerIpc.ts`)                               |
| `announcements/` | Fetching, verifying and filtering the signed announcement feed (Cointmu-ORG/CointMU-Bot#22), dismissed ids        | The IPC handlers (`ipc/announcementIpc.ts`), the banner (renderer)         |
| `updateNotice/`  | Which update notices apply: an unsupported scheduled fork, the feed's mandatory update                            | The fork check itself (`node/forkCheck.ts`), the feed (`announcements/`)   |
| `diagnostics/`   | Logging, error reporting, telemetry consent and transport, sanitizing                                             | Anything that changes app behaviour; diagnostics only observe              |
| `ipc/`           | `ipcMain` handlers per domain, validating input at the boundary (a few small domains register their own)          | Business logic; handlers call into the domain folders above                |
| `network/`       | Network profiles (mainnet, devnet), build-time gateway lists, pinned chain config, chain ID check, devnet mode    | Gateway HTTP calls (`geth/rpc/`), beacon API calls (`beacon/`)             |
| `beacon/`        | The read-only beacon API client and its response shapes                                                           | Beacon IPC handlers (`ipc/beaconIpc.ts`)                                   |
| `security/`      | Allowlists and policies: renderer/extension RPC methods, bridge origins                                           | Code that performs the guarded action                                      |
