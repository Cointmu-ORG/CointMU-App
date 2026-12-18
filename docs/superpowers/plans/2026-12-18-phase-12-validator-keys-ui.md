# Phase 12: Validator keys UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The user creates or imports the one validator key of this install, and the key never leaves main memory unencrypted. Its random password lives in `safeStorage`. Nimbus loads the key through a password file that exists only while it loads. Main talks to Nimbus through an allowlisted keymanager client.

**Architecture:** New main-process modules in `src/main/validatorKeys/` (session, import, password store, key files, slashing interchange) build on the phase 11 primitives. A new `src/main/nimbus/keymanagerClient.ts` is the only caller of the keymanager API. The full-mode start path (`fullStartup.ts`, `fullStartupWiring.ts`) gets a phase 12 key guard in place of the R8 placeholder, plus the password file steps. The renderer gets a `features/validator-keys` slice on the Staking page and one row in Settings. It talks to main only through enum IPC commands.

**Tech Stack:** Electron main (TypeScript, vitest), `@chainsafe/bls-keygen` 0.4.0, `@chainsafe/bls-keystore` 3.1.0, `@chainsafe/blst` 2.2.0 (all pinned in phase 11), Electron `safeStorage`, React renderer (FSD, steiger), i18next (7 locales), GitHub Actions (`linux-nimbus-check`).

**Spec:** `docs/node-architecture-2.0.md` sections 2.3, 3.1, 3.3, 3.4, 7.1 and 7.2. Issue #202 and decisions N7, N8, N11 and N14. Phase 10 review minors 7 and 9 (PR #237 body). Issue #241.

## Global Constraints

- Separate validator mnemonic (N7): 24 words, EIP-2334 path `m/12381/3600/0/0/0` (index 0, N14). It is shown once, checked with 3 words, and never shown, stored or logged again.
- The mnemonic and the secret key exist only in main-process memory, for the shortest time. `Uint8Array` secrets are filled with zeros after use. JS strings cannot be zeroed, so the mnemonic string is only dropped (every reference cleared). Secrets never reach logs, telemetry, crash reports, IPC payloads (except the single display and the 3 check words, ruling V5) or disk. Only the EIP-2335 keystore reaches disk.
- Keystores use scrypt (`KEYSTORE_SCRYPT_PARAMS`, phase 11). Every new keystore goes through `createVerifiedKeystore`.
- One validator per install in 2.0 (N14): create and import refuse when a key record exists.
- Keymanager on `127.0.0.1` only. The token never leaves main and is never logged. Renderer IPC takes enum commands only: no route, URL, path, token or pubkey from the renderer reaches a spawn, a file path or an HTTP call.
- No key moves between installs automatically. An imported key never runs in phase 12 (ruling V1).
- No new crypto dependency. Use the phase 11 packages, `node:crypto` and Electron `safeStorage`.
- `--doppelganger-detection` is never passed (N10). Validator copy rule (doc 3.3): never say a validator signs "nothing", and never present detection as a guarantee.
- No internal addresses, host names or personal names in code, commits, docs or PR text. Say "maintainers".
- User-facing text in all 7 locales (`de en es id ja ru zh`). Indonesian uses "Anda".
- Tests RED first. Edits only with the Edit/Write tools. Gates: `npm run typecheck`, `npm test`, `npm run lint:code` (no new findings over the MainPoS baseline at the branch point, diffed as normalized `-f unix` lists), `npm run lint:fsd`, `npm run format:check`, `npm run i18n:audit`, `npm run build` (then `git restore resources/extension.zip`), and CodeQL on the PR.
- `Closes #202` and `Closes #241` do not work into `MainPoS`. Close both by hand after the merge.

## Acceptance criteria (#202) and where they land

- **Backup screen** (mnemonic once, 3-word check, export slashing protection, rebuild message): Tasks 7, 12 and 14.
- **Import** (EIP-2335 keystore, its password, an EIP-3076 file; without the file, an explicit confirmation and no signing for 2 epochs): Tasks 8 and 10.
- **Passwords** (random password in `safeStorage`, 0600 file fallback stated in Settings, `secrets/` file written before Nimbus starts and removed once loaded, UNVERIFIED re-read checked): Tasks 5, 10, 11 and 14.
- **Keymanager client** (main only, route allowlist, token never leaves main or the logs, enum IPC): Tasks 9 and 13.
- **Redaction tests** (mnemonics and BLS keys in telemetry and logs): Task 4.
- **Tests and gates:** every task, and Task 15.
- **Carry-overs:** minor 7 in Task 1, minor 9 in Task 2, #241 in Task 3. Minor 8 (marking `blocked` as each key moves) stays in phase 14.

## Doppelganger and moving keys: what phase 12 does and what phase 14 adds

| Concern                        | Phase 12 (this plan)                                                                                                                                                                                                                                          | Phase 14 (#204)                                                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Key created in this install    | Written to `nimbus/validators/`, loaded at the next full-mode start. Doppelganger detection stays on (N10). It has no deposit yet: the deposit is phase 13.                                                                                                   | Pre-start liveness check through 2 gateways before every start with the key. State machine and red `blocked` alert.                                                                        |
| Imported key                   | Validated, re-encrypted, stored in `hold/<0xpubkey>/` with its EIP-3076 file or the no-file confirmation. It **never loads** in phase 12 (state `imported-held`). The UI says it will not run until the app has checked that it is not running anywhere else. | The guard sees no liveness for 3 finalized epochs, waits until `signingNotBeforeEpoch`, runs `slashingdb import` on the stored file, moves the key into `validators/` and restarts Nimbus. |
| Any other key in `validators/` | Moved to `hold/` before Nimbus starts (R8 behaviour, kept).                                                                                                                                                                                                   | Same, through the state machine.                                                                                                                                                           |
| Exit 129                       | Phase 10 handling, unchanged (R9).                                                                                                                                                                                                                            | Red alert, minor 8.                                                                                                                                                                        |
| Move to another install        | Not offered. No IPC deletes a key. `DELETE /eth/v1/keystores` exists in the client for phase 14 only.                                                                                                                                                         | "Move validator" through the keymanager delete, with its slashing data.                                                                                                                    |

## Rulings

Each ruling is a choice this plan makes where the doc leaves one open, with the cost if it is wrong.

- **V1.** The R8 placeholder becomes the phase 12 key guard. At start, a key in `nimbus/validators/` stays only if it equals the store record (`validator.key`) with `origin: "created"`. Every other key moves to `hold/`. Imported keys are written to `hold/`, never to `validators/`. _Cost if wrong: medium. If the user also types the new mnemonic into another client, the key runs in two places with doppelganger as the only guard. A key without a deposit cannot be slashed. The deposit is phase 13, and phase 14's liveness check closes this gap._
- **V2.** One store record `validator.key`: `{ pubkey, origin: "created" | "imported", createdAtMs, slashingProtection: "new-key" | "file" | "confirmed-none", signingNotBeforeEpoch: number | null, passwordStorage: "safe-storage" | "file", encryptedPassword: string | null }`. `validator.keyStates` (R9) gets `active-here` (created) and `imported-held` (imported). _Cost if wrong: low. Phase 14 can migrate one record._
- **V3.** `safeStorage` is used only when `isEncryptionAvailable()` is true and, on Linux, `getSelectedStorageBackend()` is not `basic_text` (that backend uses a hard-coded key). Otherwise the password goes to `<userData>/node/validator-password` (0600, temp file then rename). Nimbus never reads that file. Settings shows which one is in use. _Cost if wrong: low. A Linux desktop without a keyring keeps the password in a user-only file, as N8 allows._
- **V4.** An imported keystore is decrypted with the user's password, then re-encrypted with a new random password (scrypt, same EIP-2334 path). The user's password is dropped. _Cost if wrong: low. About 1 s of scrypt per import. The user's password, which may be reused elsewhere, is never stored._
- **V5.** For the 3-word check, main picks 3 distinct random positions and sends them with the display. The renderer sends the 3 typed words back once (`validator:create-confirm`). Main compares them with `timingSafeEqual` over UTF-8 bytes and never logs them. This is the only IPC that carries mnemonic words from the renderer to main. _Cost if wrong: low. 3 of 24 words are about 33 bits. The alternative, a check inside the renderer, keeps all 24 words in renderer memory longer._
- **V6.** A create session lives in main for at most 15 minutes. It ends on confirm, cancel, the timeout or a window close. Then the mnemonic reference is cleared. Only one session exists at a time: a second begin cancels the first. _Cost if wrong: low._
- **V7.** Password file `nimbus/secrets/0x<pubkey>` (0600) is written in the guard step, just before the Nimbus spawn. After Nimbus is ready, main polls the keymanager list every 1 s for up to 60 s. The file is removed once the key is listed, or at the timeout (with a warning that the key did not load). Every start and every stop also removes stale password files. If Task 11 shows that Nimbus 26.11.2 re-reads the file, the file stays until Nimbus exits (the doc 3.1 fallback). _Cost if wrong: medium. A key that does not load within 60 s does not validate until the next start. The log says why._
- **V8.** The keymanager allowlist: `LIST_KEYSTORES` (GET `/eth/v1/keystores`), `DELETE_KEYSTORES` (DELETE `/eth/v1/keystores`), `GET_FEE_RECIPIENT` and `SET_FEE_RECIPIENT` (GET and POST `/eth/v1/validator/{pubkey}/feerecipient`). The client reads the token from `keymanager.token` per call and has a 5 s timeout. Errors carry the command name and HTTP status only. Phase 12 exposes no IPC that deletes. _Cost if wrong: low._
- **V9.** After the key is listed, main reads its fee recipient and sets it to the selected wallet address when they differ (N17). _Cost if wrong: low. `--suggested-fee-recipient` already gives the same address at start._
- **V10.** EIP-3076 import accepts `interchange_format_version` `"5"`. `genesis_validators_root` must equal the profile's, and `data` must contain the key's pubkey. The file is limited to 10 MiB. The file is kept as `hold/0x<pubkey>/slashing_protection.json`, for phase 14 to import. _Cost if wrong: low. Phase 12 never loads the key, so the file only needs to be correct and kept._
- **V11.** Without an EIP-3076 file, import needs an explicit checkbox: "This key has not signed anything for at least the last 2 epochs." Main stores `signingNotBeforeEpoch = currentEpoch + 2`. The current epoch comes from the profile's `beaconGenesisTime`, `slotDurationMs` and 32 slots per epoch (both profiles use the mainnet preset). `mayLoadKey(record, epoch)` refuses before that epoch. Phase 12 holds the key anyway. _Cost if wrong: low. The rule holds twice: by the hold now, and by the guard check when phase 14 lifts the hold._
- **V12.** "Export slashing protection" runs `nimbus_beacon_node slashingdb export` (pinned binary, `--data-dir`) for the key's pubkey when Nimbus is not running and the database exists. When the key has never run here, it writes a valid EIP-3076 file with an empty history. When Nimbus is running, Task 11 decides: if export works while it runs, the same command is used; if not, the button explains that full node mode must be stopped first. Main opens the save dialog. The renderer sends no path. _Cost if wrong: low._
- **V13.** Create and import are offered only when the profile's `chainParams` is not null (the Staking page is already hidden otherwise). Light mode is enough to create or import. Nimbus picks the key up at the next full-mode start. _Cost if wrong: low._
- **V14.** The UI lives on the Staking page, Validator tab, as a "Your validator key" card: Create or Import when there is no key; otherwise the pubkey (shortened), origin, state, and "Export slashing protection". Settings → Network shows the password storage row only when a key exists. _Cost if wrong: low. Copy and placement only._
- **V15.** Carry-over minor 7: the selector gets `beaconGatewayPair()`, which pairs the two fastest chain-checked gateways and never includes the local node. The fork schedule read uses `beaconGateway()`, and the checkpoint read uses `beaconGatewayPair()`. _Cost if wrong: low._
- **V16.** Carry-over minor 9: when the two checkpoints differ in epoch, the re-read waits one slot (`chainParams.slotDurationMs`, 6 s on the devnet) first. _Cost if wrong: low. A start with an empty database takes 6 s longer in that case._
- **V17.** #241: Settings → Network shows "CointMU Devnet · chain ID 19129" when `systemInfo.devnetChainId` is set, and the mainnet values otherwise. Settings → About already reads the active profile's chain ID (`network:getGenesisConfig` returns `getActiveProfile().chainId`), so About gets a test, not a change. _Cost if wrong: low. Display only._

## What changed while building

The text above and the tasks below are the plan as first written. These points replace it:

- **V1 and the table:** a held key lies in `hold/0x<pubkey>-<ms>/validator/keystore.json`, with `slashing_protection.json` next to `validator/`. This is the layout the exit 129 path already used.
- **V2:** a malformed record is an error, not "no key". Otherwise the app would offer to create a second key. The guard then holds every key.
- **V5:** main compares the words with `===`. The renderer has 3 tries and saw the words itself, so timing tells it nothing. _Cost if wrong: none found._
- **V7:** measured on Nimbus 26.11.2. The password file is read only at the start, and a start without it is fatal (exit 1). So `startNimbus` writes it before every spawn, supervision restarts included, not the guard once. The load limit is 180 s, not 60 s. When the password cannot be read back, the start fails with Retry and the key is not moved. _Cost if wrong: medium. The password can be on disk for up to 3 minutes while a key fails to load._
- **V11:** `signingNotBeforeEpoch` is the current epoch + 3. The current epoch has begun already, so + 2 would give less than 2 whole epochs.
- **V12:** the export works while Nimbus runs, so there is no "stop full mode first" branch. Nimbus leaves a key that never signed out of its export, so the app adds an empty entry for it. A held, imported key gives back the file it came with. A key imported without a file has no export.
- **V14:** the card shows the whole public key, so the user can compare it.
- **V18 (new).** The generic `settings:get`, `settings:set` and `settings:getAll` IPC no longer reach the `validator` section, and `settings:get` refuses a key that is not a string (electron-store answered that with the whole store). _Cost if wrong: low. No renderer code read that section._
- **Task 11:** the e2e test (`nimbusKeyLoad.e2e.test.ts`) watches the key for 30 s after the file is gone, and also runs in the `windows-nimbus-check` job.
- **After the whole-branch review (2026-12-18):** the guard runs before every spawn, not only the first (V1), and holds a key folder with a `remote_keystore.json`. Only the app's own password file is removed, and the 180 s limit is measured with a clock (V7). Closing to the tray also ends the create session (V6). The settings IPC refuses a key with a backslash, which electron-store drops (V18).

## Review Focus

1. **A crash or quit between "password file written" and "removed".** Expected: the next start and every stop remove any `secrets/` file before anything else. Test in Task 10.
2. **The user leaves the create flow half way** (closes the window, navigates away, waits). Expected: the mnemonic is dropped and no key is written. Test in Task 7.
3. **An import of the same key that already runs here, or a second key.** Expected: refused (N14), nothing written. Test in Task 8.
4. **A keystore file that is huge, not JSON, PBKDF2-encrypted, or has a wrong password.** Expected: clear refusal codes. PBKDF2 keystores are accepted (EIP-2335 allows them) and re-encrypted with scrypt. Test in Task 8.
5. **A keymanager error or timeout whose message could carry the token or a URL with a pubkey into a log.** Expected: only the command name and the status. Test in Task 9.

---

### Task 1: Gateway reads skip the local node (minor 7)

**Files:**

- Modify: `src/main/network/endpointSelector.ts`, `src/main/node/fullStartupWiring.ts`
- Test: `src/main/network/endpointSelector.test.ts`, `src/main/node/fullStartupWiring.test.ts` (create if missing)

**Interfaces:**

- Produces: `EndpointSelector.beaconGatewayPair(): Promise<EndpointPair | null>`. `primary` is `beaconGateway()` (first round probed when due), `secondary` is the next chain-checked beacon gateway. It never returns the local endpoint.

- [ ] **Step 1:** Test `beaconGatewayPair ignores the caught-up local node`. With `setLocalEndpoint(local)` set, the pair's `primary` and `secondary` are the two gateways, never `local`. Test `beaconPair still prefers local` stays green.
- [ ] **Step 2:** Run `npx vitest run src/main/network/endpointSelector.test.ts`. Expected: FAIL (`beaconGatewayPair is not a function`, which is a TypeError, so also add an assertion on the returned ids to make the RED an AssertionError after the stub).
- [ ] **Step 3:** Implement `beaconGatewayPair` with `pairWith(gateway, beaconCandidates(s.pool))`, probing first when `isFirstRoundDue`. In `fullStartupWiring.ts`, `readGatewayForkSchedule` uses `beaconGateway()` and `readAgreedCheckpoint` uses `beaconGatewayPair()`.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `fix(node): read fork schedule and checkpoint from gateways only`.

### Task 2: Wait one slot before the checkpoint re-read (minor 9)

**Files:**

- Modify: `src/main/node/checkpoint.ts`, `src/main/node/fullStartupWiring.ts`
- Test: `src/main/node/checkpoint.test.ts`

**Interfaces:**

- Produces: `readAgreedCheckpoint(pair: CheckedPair | null, opts: { sleep: (ms: number) => Promise<void>; slotMs: number }): Promise<CheckpointResult>`.

- [ ] **Step 1:** Test `waits one slot before re-reading checkpoints one epoch apart`. The first read gives epochs 10 and 11, the second gives 11 and 11. Expect `sleep` called once with `6000`, before the second read, and the result `agreed` at epoch 11. Test `does not wait when the first read agrees`: `sleep` is never called.
- [ ] **Step 2:** Run it. Expected: FAIL (`sleep` not called).
- [ ] **Step 3:** Add the wait before every read after the first. The wiring passes `sleep` and `getActiveProfile().chainParams.slotDurationMs` (`readAgreedCheckpoint` only runs when `chainParams` is not null; otherwise the preflight refused).
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `fix(node): wait one slot before re-reading a split checkpoint`.

### Task 3: Settings shows the active network (#241)

**Files:**

- Modify: `src/renderer/src/widgets/settings-panels/ui/network-settings.component.tsx`, `src/renderer/src/locales/*/settings.json`
- Test: `src/renderer/src/widgets/settings-panels/ui/network-settings.component.test.tsx` (new), `src/renderer/src/widgets/settings-panels/ui/about-settings.component.test.tsx` (new)

- [ ] **Step 1:** Test `shows the devnet name and chain ID in a devnet session`. With `window.systemInfo.devnetChainId = 19129`, the row reads `CointMU Devnet · chain ID 19129`. Test `shows mainnet otherwise`: `CointMU Mainnet · chain ID 1912`. About test: `getGenesisConfig` resolves `{ config: { chainId: 19129 } }`, and the chain ID row shows `19129`. Render in a jsdom root.
- [ ] **Step 2:** Run them. Expected: the devnet Network test FAILS (shows 1912). The About test passes (V17), recorded as a characterization test.
- [ ] **Step 3:** Use `readDevnetChainId()` from `widgets/layout` (or move it to `shared/model` if steiger refuses a cross-widget import). Add the key `settings:networkSettings.devnetName` = "CointMU Devnet" in 7 locales. The product name is not translated.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `fix(settings): show the active network name and chain id`.

### Task 4: Redaction tests for validator secrets

**Files:**

- Modify: `src/main/diagnostics/sanitize.ts` (only if a test is RED)
- Test: `src/main/diagnostics/sanitize.test.ts`, `src/main/diagnostics/logging.test.ts` (create if missing)

- [ ] **Step 1:** Tests in a `validator secrets` block, each with an input built at test time (never a literal key): a `generateValidatorMnemonic()` phrase plain, as a JSON array, and as a numbered list (`1. word 2. word …`); a BLS secret key (64 hex), pubkey (96 hex) and signature (192 hex), with and without `0x`; a whole `createVerifiedKeystore` JSON. Assert that none of the words (except BIP-39 words that occur in the surrounding text) and no hex secret survives `sanitizeText`. Assert the same through the local log sanitizer (`localSanitizer.ts`).
- [ ] **Step 2:** Run `npx vitest run src/main/diagnostics`. Expected: the numbered list case FAILS (`MNEMONIC_GAP_PATTERN` does not allow `1.` between words). The others pass as characterization tests. Prove that they bite: disable `LONG_HEX_PATTERN` and `redactMnemonics` one at a time, and see an AssertionError each time.
- [ ] **Step 3:** Allow an optional list number (`\d{1,2}[.)]?`) inside a mnemonic gap.
- [ ] **Step 4:** Run it. Expected: PASS, with no change to the other sanitize tests.
- [ ] **Step 5:** Commit `fix(diagnostics): redact numbered mnemonic lists`.

### Task 5: Key record and password store (N8)

**Files:**

- Create: `src/main/validatorKeys/keyRecord.ts`, `src/main/validatorKeys/passwordStore.ts`
- Test: `src/main/validatorKeys/keyRecord.test.ts`, `src/main/validatorKeys/passwordStore.test.ts`

**Interfaces:**

- Produces: `type ValidatorKeyRecord` (ruling V2), `readKeyRecord(store): ValidatorKeyRecord | null` (an invalid shape gives null and a warning without values), `writeKeyRecord(store, record): void`, `KEY_RECORD_KEY = "validator.key"`.
- Produces: `type PasswordStorage = "safe-storage" | "file"`, `choosePasswordStorage(safe: SafeStorageLike, platform: NodeJS.Platform): PasswordStorage`, `savePassword(deps, password: string): Promise<{ storage; encryptedPassword: string | null }>`, `loadPassword(deps, record): Promise<string>`, where `deps = { safe: SafeStorageLike; filePath: string }` and `SafeStorageLike = Pick<SafeStorage, "isEncryptionAvailable" | "encryptString" | "decryptString" | "getSelectedStorageBackend">`.

- [ ] **Step 1:** Tests: `basic_text` on Linux gives `file`; unavailable encryption gives `file`; macOS with encryption gives `safe-storage`; a `safe-storage` round trip returns the password and stores base64 only; the `file` path writes mode `0o600` (POSIX) through a temp file and rename, and the file holds the password; `readKeyRecord` refuses a record with a bad pubkey (not `0x` + 96 hex).
- [ ] **Step 2:** Run them. Expected: FAIL (modules missing; add the stubs so the RED is an AssertionError).
- [ ] **Step 3:** Implement. The password is `randomBytes(32).toString("hex")`, made by the caller (Tasks 7, 8).
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `feat(validator): store the keystore password in safeStorage or a user-only file`.

### Task 6: Key files on disk

**Files:**

- Create: `src/main/validatorKeys/keyFiles.ts`
- Modify: `src/main/node/nodeFiles.ts` (export `makeOwnerOnlyDirs`)
- Test: `src/main/validatorKeys/keyFiles.test.ts`

**Interfaces:**

- Produces: `writeKeystore(root: string, place: "validators" | "hold", keystore: IKeystore, extra?: { slashingJson: string }): Promise<void>`. It writes `<root>/nimbus/validators/0x<pubkey>/keystore.json` or `<root>/hold/0x<pubkey>/keystore.json` (dirs 0700, files 0600, temp file then rename), plus `slashing_protection.json` in hold.
- Produces: `writePasswordFile(root, pubkey, password): Promise<void>`, `removePasswordFiles(root): Promise<number>` (every file in `nimbus/secrets/`), `listValidatorPubkeys(root): Promise<string[]>`.

- [ ] **Step 1:** Tests in a temp dir: modes 0700/0600; a `validators` write and a `hold` write land in the right folder; `writeKeystore` refuses to overwrite an existing keystore folder; `removePasswordFiles` removes every file and returns the count; a missing `secrets/` gives 0.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Pubkeys are lower-case `0x` + 96 hex, checked before any path join.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `feat(validator): write keystores and password files owner-only`.

### Task 7: Create session (mnemonic once, 3-word check)

**Files:**

- Create: `src/main/validatorKeys/createSession.ts`
- Test: `src/main/validatorKeys/createSession.test.ts`

**Interfaces:**

- Consumes: `generateValidatorMnemonic`, `deriveSigningKey`, `signingKeyPath`, `createVerifiedKeystore` (phase 11); Tasks 5 and 6.
- Produces: `createKeySessions(deps: CreateDeps)`, returning `{ begin(): { words: string[]; checkPositions: [number, number, number] }; confirm(answers: readonly string[]): Promise<{ pubkey: string }>; cancel(): void }`. `CreateDeps = { store; nodeRoot: string; passwords; now; setTimer; clearTimer }`. `CREATE_SESSION_TTL_MS = 15 * 60_000`.
- Errors: `ValidatorKeyErrorCode` gains `KEY_EXISTS`, `NO_SESSION`, `CHECK_FAILED`.

- [ ] **Step 1:** Tests: `begin` returns 24 words and 3 distinct positions in 0..23; `confirm` with the right words writes a `validators` keystore whose pubkey equals `publicKeyOf(deriveSigningKey(phrase, 0))`, a record with `origin: "created"`, `slashingProtection: "new-key"` and state `active-here`, and fills the secret with zeros (spy on the buffer); a wrong word gives `CHECK_FAILED`, writes nothing and keeps the session for a retry; a third failure ends the session; `confirm` after the TTL or after `cancel` gives `NO_SESSION`; `begin` with a record present gives `KEY_EXISTS`; a second `begin` replaces the first (the first words no longer confirm).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. The session holds the phrase in a closure variable that is set to null on every end path. Words are compared after `trim().toLowerCase()`, with `timingSafeEqual` on equal-length buffers.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `feat(validator): create the validator key from a one-time mnemonic`.

### Task 8: Import with EIP-3076

**Files:**

- Create: `src/main/validatorKeys/slashingInterchange.ts`, `src/main/validatorKeys/importKey.ts`
- Test: `src/main/validatorKeys/slashingInterchange.test.ts`, `src/main/validatorKeys/importKey.test.ts`, fixtures under `src/main/validatorKeys/fixtures/`

**Interfaces:**

- Produces: `parseInterchange(json: string, expected: { pubkey: string; genesisValidatorsRoot: string }): void` (throws `ValidatorKeyError` `INVALID_SLASHING_FILE`), and `emptyInterchange(pubkey, genesisValidatorsRoot): string`.
- Produces: `currentEpoch(params: ChainParams, nowMs: number): number`, `mayLoadKey(record: ValidatorKeyRecord, epoch: number): boolean`.
- Produces: `importValidatorKey(deps, input: { keystoreJson: string; password: string; slashing: { kind: "file"; json: string } | { kind: "confirmed-none" } }): Promise<{ pubkey: string }>`. Size cap `MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024` for both files.

- [ ] **Step 1:** Tests: a phase 11 fixture keystore with the right password imports into `hold/`, re-encrypted (the stored `crypto.kdf.function` is `scrypt` and it decrypts with the stored random password, not the user's); the record has `origin: "imported"` and state `imported-held`; a wrong password gives `WRONG_PASSWORD` and writes nothing; a PBKDF2 keystore imports; non-JSON and an oversized file give `INVALID_INPUT`; an interchange with another genesis root, version `"4"`, or without the pubkey gives `INVALID_SLASHING_FILE`; `confirmed-none` stores `signingNotBeforeEpoch = currentEpoch + 2`; `mayLoadKey` is false one epoch before and true at that epoch; an existing record gives `KEY_EXISTS`; `currentEpoch` at genesis + 32 slots is 1.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement per V4, V10 and V11. The decrypted secret is zeroed in `finally`.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `feat(validator): import a keystore with its slashing protection`.

### Task 9: Keymanager client (N11)

**Files:**

- Create: `src/main/nimbus/keymanagerClient.ts`
- Test: `src/main/nimbus/keymanagerClient.test.ts`

**Interfaces:**

- Produces: `KeymanagerCommand` (`as const`: `LIST_KEYSTORES`, `DELETE_KEYSTORES`, `GET_FEE_RECIPIENT`, `SET_FEE_RECIPIENT`), and `createKeymanagerClient(deps: { port: () => number; tokenPath: string; fetch: typeof fetch; readFile })`, returning `{ listKeystores(): Promise<string[]>; deleteKeystores(pubkeys: string[]): Promise<unknown>; getFeeRecipient(pubkey): Promise<string>; setFeeRecipient(pubkey, address): Promise<void> }`. `KeymanagerError` has `command` and `status` only. `KEYMANAGER_TIMEOUT_MS = 5000`.

- [ ] **Step 1:** Tests with a fake `fetch`: every call goes to `http://127.0.0.1:<port>` with `Authorization: Bearer <token>`; the URL path of each command matches V8; a pubkey that is not `0x` + 96 hex and an address that is not 20 bytes are refused before any fetch; a 401 gives `KeymanagerError` whose `message`, `stack` and `String(error)` contain neither the token nor the pubkey; a timeout aborts at 5 s; no method other than the 4 commands exists on the client.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. The route table is a frozen map from command to method and path template.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `feat(nimbus): add the allowlisted keymanager client`.

### Task 10: Start path: key guard, password file, load check

**Files:**

- Create: `src/main/validatorKeys/startGuard.ts`
- Modify: `src/main/node/fullStartup.ts`, `src/main/node/fullStartupWiring.ts`, `src/main/node/fullStop.ts`
- Test: `src/main/validatorKeys/startGuard.test.ts`, `src/main/node/fullStartup.test.ts`

**Interfaces:**

- Produces: `guardKeysBeforeStart(deps): Promise<{ loadPubkey: string | null }>`. It removes stale password files, moves every key in `validators/` that is not the `created` record (or fails `mayLoadKey`) to `hold/`, and writes the password file for the key it keeps.
- Produces: `confirmKeyLoaded(deps: { client; pubkey; feeRecipient: string | null; sleep; now; root }): Promise<boolean>`. It polls every `KEY_LOAD_POLL_MS = 1000` up to `KEY_LOAD_TIMEOUT_MS = 60_000`, removes the password file, then applies V9.
- `FullStartupDeps`: `hasKeys` and `holdKeys` are replaced by `guardKeys(): Promise<string | null>` and `afterNimbusReady(pubkey: string | null): Promise<void>`.

- [ ] **Step 1:** Tests: a created key stays and gets its password file before `startNimbus` runs (order asserted); an unknown key and an imported key move to `hold/`; stale `secrets/` files are removed first; `confirmKeyLoaded` removes the file once the list contains the key, and also at the timeout, returning false; the stop path removes password files; `guardKeys` runs after geth is ready, as `holdKeys` did.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement and wire. Fold the R8 comment into a V1 comment.
- [ ] **Step 4:** Run `npx vitest run src/main/node src/main/validatorKeys src/main/nimbus`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(node): load the created key with a short-lived password file`.

### Task 11: Verify Nimbus 26.11.2 password re-read and export (UNVERIFIED in doc 3.1)

**Files:**

- Create: `src/main/nimbus/nimbusKeyLoad.e2e.test.ts`
- Modify: `.github/workflows/windows-geth-check.yml` (job `linux-nimbus-check`: run the new file too), `docs/node-architecture-2.0.md` 3.1 (replace the UNVERIFIED sentence with the result and the run link)

- [ ] **Step 1:** The e2e test (skipped unless `NIMBUS_E2E=1`, like `nimbusShutdown.e2e.test.ts`) starts the pinned Nimbus with the devnet chain config, no peers, the keymanager on a scanned port, and one created test key with its password file. It asserts: the keymanager lists the key; after the password file is removed, `LIST_KEYSTORES`, `SET_FEE_RECIPIENT` and `GET_FEE_RECIPIENT` succeed and the key stays listed for 60 s; the Nimbus log has no line that names the `secrets` path after removal; `slashingdb export` while Nimbus runs gives either a valid interchange or an error (the test records which, for V12); `slashingdb export` after the stop gives a valid interchange for the key.
- [ ] **Step 2:** Run it locally on a test machine with the pinned binary (`NIMBUS_E2E=1 NIMBUS_E2E_USER_DATA=<copy> npx vitest run src/main/nimbus/nimbusKeyLoad.e2e.test.ts`). Expected: PASS, or a failure that proves the re-read; then V7's fallback applies, and Task 10 changes before this task is done.
- [ ] **Step 3:** Update doc 3.1 with the measured behaviour, and V12 with the export result.
- [ ] **Step 4:** Commit `test(nimbus): verify the password file and export behaviour of 26.11.2`.

### Task 12: Export slashing protection

**Files:**

- Create: `src/main/validatorKeys/slashingExport.ts`
- Test: `src/main/validatorKeys/slashingExport.test.ts`

**Interfaces:**

- Produces: `exportSlashingProtection(deps: { record; isNimbusRunning(): boolean; hasNimbusDb(): Promise<boolean>; runExport(outPath: string): Promise<void>; chooseSavePath(): Promise<string | null>; writeFile; genesisValidatorsRoot }): Promise<"saved" | "cancelled" | "stop-full-mode-first">`.

- [ ] **Step 1:** Tests: no database gives `emptyInterchange` written to the chosen path; a database with Nimbus stopped runs `runExport` with the binary arguments `slashingdb export <tmp> --data-dir=<nimbus>` plus the pubkey filter that Task 11 confirmed; a cancelled dialog writes nothing; the "Nimbus running" branch follows Task 11's result.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. The export reaches the chosen path through a temp file and is checked with `parseInterchange` before the rename.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `feat(validator): export slashing protection`.

### Task 13: Validator IPC (enum commands only)

**Files:**

- Create: `src/main/ipc/validatorKeysIpc.ts`, `src/bridge/validator-keys.ts`
- Modify: `src/bridge/ipc-channels.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, `src/main/app/` (handler registration, window-close cancel)
- Test: `src/main/ipc/validatorKeysIpc.test.ts`

**Interfaces:**

- Produces: `VALIDATOR_KEY_CHANNELS = { GET_SUMMARY: "validator:get-summary", CREATE_BEGIN: "validator:create-begin", CREATE_CONFIRM: "validator:create-confirm", CREATE_CANCEL: "validator:create-cancel", IMPORT_PICK_KEYSTORE: "validator:import-pick-keystore", IMPORT_PICK_SLASHING: "validator:import-pick-slashing", IMPORT: "validator:import", EXPORT_SLASHING: "validator:export-slashing" }`.
- `ValidatorKeySummary = { key: null | { pubkey; origin; state; passwordStorage; slashingProtection } ; canCreate: boolean }`.
- The pick channels open the main-process file dialog and keep the file content in the pending import. They return only `{ pubkey }` or `{ picked: true }`. `IMPORT` takes `{ password: string; withoutSlashingFile: boolean }`.

- [ ] **Step 1:** Tests: each handler refuses extra or mistyped arguments (`TypeError`); `CREATE_CONFIRM` accepts exactly 3 strings of at most 8 letters; `IMPORT` refuses a password over 1024 characters; no handler accepts a path, URL or pubkey; errors cross IPC as `{ code }` only, never with a message that could hold input; the summary never contains the encrypted password.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement and register. A window close calls `cancel()` on the create session and drops the pending import.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `feat(validator): add validator key IPC with enum commands`.

### Task 14: Renderer: create, backup, import, summary, Settings row

**Files:**

- Create: `src/renderer/src/features/validator-keys/` (`model/validator-keys.store.ts`, `ui/validator-key-card.component.tsx`, `ui/create-key-flow.component.tsx`, `ui/import-key-form.component.tsx`, `index.ts`)
- Modify: the Staking page Validator tab, `src/renderer/src/widgets/settings-panels/ui/network-settings.component.tsx`, `src/renderer/src/locales/*/staking.json` and `settings.json`
- Test: component tests next to each component

- [ ] **Step 1:** Tests: the create flow shows the 24 words once, and after "I have written them down" the words are no longer in the DOM or the store; the check step asks for the 3 positions from main; a wrong word shows the localized error; the backup step shows "Export slashing protection" and the rebuild message; the import form keeps Import disabled until a keystore is picked and either a slashing file is picked or the 2-epoch box is checked; an imported key shows the "will not run until checked" text; Settings shows the password row for each storage kind and hides it with no key; an i18n test proves the new keys exist in all 7 locales and that `id` uses "Anda".
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Copy (en):
  - Rebuild message: "These 24 words alone can rebuild your validator key, for example with the staking deposit CLI. Anyone who has them can run your validator. Never type them into a website."
  - Imported, held: "Key imported. It will not run until the app has checked that it is not running anywhere else."
  - No slashing file checkbox: "This key has not signed anything for at least the last 2 epochs (about 13 minutes)." The minutes come from the profile's slot time.
  - Password row: "Validator key password" with "Kept in your system's keychain" or "Kept in a file only your user account can read (no system keychain was found)".
- [ ] **Step 4:** Run them, then `npm run lint:fsd` and `npm run i18n:audit`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(staking): validator key card with create, backup and import`.

### Task 15: Docs, full gates, PR

- [ ] **Step 1:** Doc 3.1/3.4: record V1, V3, V4, V7 and V12 where the doc left the choice open. Doc 9: note that phase 12 is done.
- [ ] **Step 2:** Run every gate in Global Constraints. Expected: all pass, with the oxlint list unchanged against the baseline.
- [ ] **Step 3:** Run `graphify update .`.
- [ ] **Step 4:** Push `feat/validator-keys-ui` and open the PR into `MainPoS`, with the rulings, the Task 11 evidence and the carry-overs. Close #202 and #241 by hand after the merge.
