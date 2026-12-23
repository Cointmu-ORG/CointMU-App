# Phase 16: Voluntary exit and withdrawal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The user can end their validator from the app. With the key, main signs a voluntary exit and posts it to the local Nimbus and the gateways. Without the key, the wallet sends an EIP-7002 withdrawal request. The validator card shows the whole life of the validator, with times, and marks the user's own one.

**Architecture:** A new main module `src/main/validatorExit/` reads the validator from the beacon pair, signs the exit with the `validatorKeys/` glue, and posts it. The wallet path mirrors the phase 13 deposit: main prepares the call, the wallet signs it in the renderer, main checks what was signed, confirms natively and broadcasts. The renderer gets a `validator-exit` widget with both paths, and the `validator` entity gets the exit epochs and two new states.

**Tech Stack:** Electron main (TypeScript, vitest), `@chainsafe/blst` and `@lodestar/types` (pinned in phase 11), ethers, React renderer (FSD, steiger), i18next (7 locales). No new dependency.

**Spec:** `docs/node-architecture-2.0.md` section 3.5 (with 3.1 and 7.1). Issue #206, decision N6.

## Global Constraints

- An exit cannot be undone. Main compares the typed validator index with the chain's, and asks once more in a native dialog whose facts come only from main (design 7.1).
- The renderer sends a decimal index and a signed transaction, nothing else. No public key, address, path or URL.
- The secret key is decrypted only after the user confirmed, and is zeroed after signing.
- User-facing text in all 7 locales (`de en es id ja ru zh`). Indonesian uses "Anda". No internal addresses or host names anywhere. Say "maintainers".
- Tests RED first. Edits only with the Edit/Write tools. Gates as in phase 14.
- `Closes #206` does not work into `MainPoS`. Close it by hand after the merge.

## Acceptance criteria (#206) and where they land

- **Exit signed in validatorKeys/, posted to the local Nimbus and the gateways, typed index:** Tasks 1, 2, 4 and 6.
- **EIP-7002 exit from the wallet when the keys are lost:** Tasks 3, 4 and 6.
- **SHARD_COMMITTEE_PERIOD and the withdrawability delay as times:** Task 5 and 6.
- **Validator card pending … withdrawn/slashed with "Your validator":** Task 5.
- **Tested against Nimbus's `deposits exit`:** Task 1. See E9 for what this does and does not cover.
- **Tests and gates:** every task, and Task 7.

## Rulings

Each ruling is a choice this plan makes where the doc leaves one open, with the cost if it is wrong.

- **E1.** The signing domain uses `CAPELLA_FORK_VERSION` on every fork from Deneb on (EIP-7044). It is pinned in the profile's `chainParams` and tested against the pinned `config.yaml`; no server is asked for it. _Cost if wrong: low. Before Deneb a node refuses the exit, and nothing happens._
- **E2.** One server that answers is enough to read the validator; when two answer they must agree on index, key and credentials, or the exit is refused. A wrong status cannot cause harm: the chain checks it again. _Cost if wrong: low._
- **E3.** The exit is offered for every key state but `exited`: active, held, blocked and moved-out keys all still have their keystore here. An exit is not a slashable message, so signing it while the key runs elsewhere is safe. _Cost if wrong: low._
- **E4.** The exit goes to the local Nimbus (when caught up) and both gateways. One acceptance is a success. Main then stores when it was sent, so the card says "sent" after a restart. While the chain still shows the validator as active the user may send it again: the same exit twice does nothing. _Cost if wrong: low._
- **E5.** The wallet path is offered on the validator card for any followed validator whose withdrawal address is the active account. The keys are lost in this case, so it does not need a key record. The user follows the validator by its index first. _Cost if wrong: low._
- **E6.** The EIP-7002 request is 56 bytes: the public key and amount 0, a full exit. Its value is the fee the contract states at that moment. A fee above 0.1 CMU is refused, so a lying server cannot drain the wallet. An excess fee is not paid back, so nothing is added on top. _Cost if wrong: low. If the fee rises before inclusion the transaction reverts and only gas is lost._
- **E7.** Main checks the exit age (`activation_epoch + SHARD_COMMITTEE_PERIOD`) for both paths. The chain ignores an early EIP-7002 request without an error and keeps the fee. _Cost if wrong: low._
- **E8.** The user's own validator is always on the card, found by its public key, without following it. Its key keeps running until the exit epoch; the start guard then sets `exited` at the next start (phase 14 L6). _Cost if wrong: low._
- **E9.** The cross-check runs the pinned Nimbus binary's `deposits exit` with a throwaway key against a local fake REST server that records what Nimbus posts. BLS signatures are deterministic, so equal bytes prove the same message, domain and encoding. A real exit of a devnet validator cannot be undone and needs the maintainers' OK. _Cost if wrong: low._

## Known limit

The gateway proxies of CointMU-Node answer 405 to `POST /eth/v1/beacon/pool/voluntary_exits` (`check-proxy.sh` asserts it). Until the maintainers allow that one route, the first path works only with a caught-up local node, and light mode answers `EXIT_REFUSED`. The wallet path uses the JSON-RPC route and is not affected.

## Review Focus

1. **The typed index is right, but the key belongs to another validator.** Expected: refused before the native dialog. Test in Task 4.
2. **Two servers answer with different validators for one index.** Expected: refused. Test in Task 2.
3. **The validator is younger than 256 epochs.** Expected: no transaction, no signature. Test in Tasks 2 and 4.
4. **The withdrawal contract does not exist on the chain** (`eth_call` answers `0x`). Expected: refused, not "fee 0". Test in Task 3.
5. **The renderer returns another signed transaction** (value, data, target, chain or sender). Expected: refused. Test in Task 4.

---

### Task 1: Sign the exit

**Files:** `src/main/network/networkProfiles.ts`, `src/main/validatorExit/voluntaryExit.ts` and its test, `src/main/validatorExit/fixtures/nimbus-exit-v26.11.2.json`

- [ ] Tests: the signature equals the one Nimbus v26.11.2 posted for the same key, index and epoch; `capellaForkVersion` equals the pinned `config.yaml`. RED.
- [ ] Implement `signVoluntaryExit`. GREEN.

### Task 2: Read the validator, post the exit

**Files:** `src/main/validatorExit/exitSubject.ts`, `src/main/validatorExit/exitBroadcast.ts` and their tests, `src/main/beacon/beaconChain.ts`, `src/bridge/beacon.ts`, `src/main/network/gatewayHttp.ts`

- [ ] Tests: unknown, pending, exiting, too early, exactly old enough, no answer, one answer, two answers that differ; the post goes to each server once, one acceptance passes, none refuses. RED.
- [ ] Implement. GREEN.

### Task 3: The EIP-7002 request

**Files:** `src/main/validatorExit/exitRequest.ts` and its test

- [ ] Tests: 56 bytes with amount 0; the fee is read; `0x`, an error and a fee above the cap refuse. RED.
- [ ] Implement. GREEN.

### Task 4: Sessions, confirmation, IPC

**Files:** `src/bridge/validator-exit.ts`, `src/bridge/validator-keys.ts`, `src/bridge/ipc-channels.ts`, `src/main/validatorExit/keyExit.ts`, `walletExit.ts`, `confirmExit.ts`, `appExit.ts` and tests, `src/main/validatorKeys/keyFiles.ts`, `keyRecord.ts`, `src/main/validatorDeposit/` (shared check of a signed call and shared broadcast), `src/main/ipc/validatorExitIpc.ts` and its test, `src/preload/`, shell text

- [ ] Tests: the review focus cases; decline signs nothing; a held key signs; the sent time is stored only after an acceptance. RED.
- [ ] Implement. GREEN.

### Task 5: The validator card

**Files:** `src/renderer/src/entities/validator/`, `src/renderer/src/features/staking-validator/ui/`

- [ ] Tests: `withdrawal_possible` and `withdrawal_done`; epochs to times; the badge; the own validator without following it. RED.
- [ ] Implement. GREEN.

### Task 6: Exit widget

**Files:** `src/renderer/src/widgets/validator-exit/`, `src/renderer/src/features/validator-keys/ui/validator-key-card.component.tsx`, `src/renderer/src/pages/staking/ui/staking-page.tsx`, 7 locales

- [ ] Tests: no button before the exit age, only its time; the typed index opens the button; sent and exiting states; the wallet path shows only for the withdrawal account; main's codes show. RED.
- [ ] Implement. GREEN.

### Task 7: Gates, docs and PR

- [ ] typecheck, tests, lint (diff against the MainPoS baseline), steiger, prettier, i18n audit, build.
- [ ] Update doc 3.5. Open the PR into `MainPoS`.
