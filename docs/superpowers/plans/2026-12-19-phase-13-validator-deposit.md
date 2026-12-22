# Phase 13: Validator deposit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The user stakes exactly 32 CMU for the validator key of this install. Main builds and checks the deposit, the wallet signs it, and main checks the signed transaction again before it sends it.

**Architecture:** A new main-process folder `src/main/validatorDeposit/` builds on the phase 11 primitives and the phase 12 key vault. It has two commands: prepare (checks 1-7 and the contract check, returns the transaction) and submit (checks the signed transaction, asks in a native dialog, checks the chain again, records and broadcasts). The renderer gets a `widgets/validator-deposit` slice, because the flow needs both the wallet feature and the validator key feature. It reuses the send confirmation for the wallet approval.

**Tech Stack:** Electron main (TypeScript, vitest), `@chainsafe/blst`, `@lodestar/types`, `ethers`, React renderer (FSD, steiger), i18next (7 locales). No new dependency.

**Spec:** `docs/node-architecture-2.0.md` sections 1.3, 3.2, 3.6 and 7.1. Issue #203, decisions N6, N9 and N12.

## Global Constraints

- The amount is exactly 32 CMU. No top-ups (doc 3.2).
- The secret key exists only in main, only while it signs, and is filled with zeros after use.
- The renderer sends only an enum (which kind of withdrawal credentials) and a signed transaction. It sends no address, public key, contract or URL.
- Failures cross IPC as codes only.
- A check that cannot be made refuses. Nothing is sent on a guess.
- User-facing text in all 7 locales. Indonesian uses "Anda". No internal addresses or host names anywhere.
- Edits only with the Edit/Write tools. Gates as in phase 12.
- `Closes #203` does not work into `MainPoS`. Close it by hand after the merge.

## Acceptance criteria (#203) and where they land

- **Contract cross-check:** Task 3.
- **0x01 default, 0x02 advanced:** Tasks 2, 5 and 7.
- **Checks 1-7 in main:** Task 2 (1-6) and Task 3 (7).
- **Warning screen, typed amount, offline penalties:** Task 7.
- **Decoded fields in the existing approval view:** Task 6 (app) and Task 8 (extension).
- **Tests and gates:** every task.

## Rulings

Each ruling is a choice this plan makes where the doc leaves one open, with the cost if it is wrong.

- **D1.** `ChainParams` gets `genesisForkVersion`. A test compares it with the pinned `config.yaml`. The deposit-cli cross-check in CI now uses the devnet profile's value, as doc 3.1 planned. Mainnet has no chain parameters yet, so it offers no deposit. _Cost if wrong: low._
- **D2.** Only a key in the state `active-here` can deposit. An imported key stays in `hold/` until phase 14, so its validator would be offline from its first epoch. _Cost if wrong: low. The user waits for phase 14._
- **D3.** The sources are the caught-up local node alone, or two gateways. With one gateway the deposit refuses. _Cost if wrong: low. A dev run with one endpoint cannot deposit._
- **D4.** Check 7 also reads `/eth/v1/beacon/states/head/pending_deposits`. After Electra a deposit waits there, so the `validators` route alone does not see it, and a second deposit would pass. Measured on 2026-12-19: Lighthouse 8.3.3 and Nimbus 26.11.2 both serve the route. _Cost if wrong: low._
- **D5.** Main records a sent deposit (`validator.deposit`: public key, transaction hash, sender, time) before it broadcasts. A record whose transaction is known or mined refuses a second deposit. A reverted or unknown transaction does not: the wallet signs at its next mined nonce, so a lost transaction and its replacement cannot both be mined. _Cost if wrong: medium. 32 CMU more go to the same validator, and they come back through the withdrawal sweep or the exit._
- **D6.** The wallet signs in the renderer, as every send does. Main then accepts only a transaction that equals the prepared one (contract, call data, value, chain, sender), and shows a native dialog with the facts (doc 7.1). The facts in the dialog come from main, only the labels come from the locale text. _Cost if wrong: low._
- **D7.** The withdrawal address is the active wallet address from the settings store, and the sender must be the same address. _Cost if wrong: medium. A user who wants to withdraw to another wallet cannot do it in 2.0._
- **D8.** "The existing approval view" is the send confirmation in the app, which gets the decoded fields. The extension's approval popup also decodes a deposit that a site asks for, because doc 7.1 lists phishing call data as the threat. _Cost if wrong: low. Display only._
- **D9.** The card on the Staking page shows whether the deposit was sent or included. The validator state machine stays in phase 14, and "Your validator" in phase 16. _Cost if wrong: low._

## Review Focus

1. **The same deposit twice** (double click, app restart, a server that is behind). Expected: refused. Tests in Tasks 3 and 4.
2. **A renderer that sends another transaction** (other contract, credentials, value, chain or sender). Expected: refused before the dialog. Test in Task 4.
3. **The two servers disagree or one does not answer.** Expected: refused with the reason. Test in Task 3.
4. **The broadcast times out although a server took the transaction.** Expected: it counts as sent. Test in Task 4.
5. **The user switches the wallet account between prepare and submit.** Expected: the sender check refuses. Test in Task 4.

---

### Task 1: Pin the genesis fork version

**Files:** `src/main/network/networkProfiles.ts`, `src/main/network/networkProfiles.chainParams.test.ts`, `scripts/validator-keys/cross-check.ts`, `docs/node-architecture-2.0.md`

- [ ] Test: the devnet's `genesisForkVersion` equals `GENESIS_FORK_VERSION` in the pinned `config.yaml`. RED.
- [ ] Add the field and the value. Use it in the CI cross-check. GREEN.

### Task 2: Checks 1-6

**Files:** `src/main/validatorDeposit/depositChecks.ts` and its test

**Interface:** `checkDepositData(data: DepositDataJson, expected: ExpectedDeposit): void`, throws `DEPOSIT_DATA_INVALID` and names the check in the message.

- [ ] Test: the deposit-cli fixture passes for 0x01 and 0x02. One case per check with one wrong value, and a signature made for another fork version. RED.
- [ ] Implement. GREEN.

### Task 3: Contract check and check 7

**Files:** `src/main/validatorDeposit/depositChainChecks.ts` and its test, `src/main/network/gatewayProbe.ts` (share the contract comparison)

**Interface:** `checkDepositOnChain(pair: EndpointPair | null, subject: DepositSubject): Promise<void>`

- [ ] Tests: two agreeing gateways pass. One other contract or chain ID, a known key, a pending deposit, one gateway only, no answer, and a malformed answer refuse. The local node alone passes. RED.
- [ ] Implement. GREEN.

### Task 4: Transaction, record and session

**Files:** `depositTransaction.ts`, `depositRecord.ts`, `depositSession.ts` and their tests; `src/main/validatorKeys/keyFiles.ts` (`readActiveKeystore`)

- [ ] Tests for every refusal of submit, the record states, and the order dialog, checks, record, broadcast. RED.
- [ ] Implement. GREEN.

### Task 5: IPC, native dialog and wiring

**Files:** `src/bridge/validator-deposit.ts`, `src/bridge/ipc-channels.ts`, `src/main/ipc/validatorDepositIpc.ts`, `src/main/validatorDeposit/confirmDeposit.ts`, `src/main/app/index.ts`, `src/main/app/shellText.ts`, `src/preload/`

- [ ] Tests: malformed arguments, codes only, the dialog's facts. RED, then GREEN.

### Task 6: Wallet approval with decoded fields

**Files:** `src/renderer/src/features/wallet/` (send summary details, `contract-call.ts`, exports)

- [ ] Test: the confirmation shows each decoded field. RED, then GREEN.

### Task 7: Deposit flow

**Files:** `src/renderer/src/widgets/validator-deposit/`, `src/renderer/src/pages/staking/ui/staking-page.tsx`, 7 locales

- [ ] Tests: the typed amount gates the button, 0x01 is the default, the call data is decoded and compared, main's refusals show. RED, then GREEN.

### Task 8: Deposit fields in the extension popup

**Files:** `extension/shared/deposit-calldata.js`, `extension/shared/approval-view.js`, `extension/locales/*.json`

- [ ] Test: canonical deposit call data gives the validator key and the withdrawal credentials. Anything else keeps today's view. RED, then GREEN.

### Task 9: Gates, docs and PR

- [ ] typecheck, tests, lint (diff against the MainPoS baseline), steiger, prettier, i18n audit, build.
- [ ] Update doc 3.2. Open the PR into `MainPoS`.
