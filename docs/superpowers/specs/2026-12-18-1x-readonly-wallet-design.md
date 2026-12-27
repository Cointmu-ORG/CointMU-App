# 1.11.0: the 1.x desktop app becomes a read-only wallet and explorer (design)

Status: approved by the maintainers on Dec 18, 2026. Target: released before Dec 29, the date of
the end-of-mining announcement.

**Dates changed on Dec 25, 2026:** the freeze is planned for Dec 30 and the relaunch for about Jan 6.
The Jan 5 and Jan 24 dates below are the ones this design was approved with.

## Why

Chain 1912 freezes on Jan 5 and relaunches as Proof of Stake around Jan 24. The 1.x app's local
geth 1.10.26 cannot follow the PoS chain. Until now the desktop app read everything from that
local node, so after the freeze it would show a stale or forked chain, and a send could land in a
fork that is thrown away. 1.11.0 keeps 1.x users' balances and history visible through the freeze
and after the relaunch by reading from the CointMU servers. It sends nothing.

## Goals

- No mining in the UI. The local geth node is never spawned. The local chain data stays on disk,
  untouched.
- Every send path disabled: coin and token transfers in the app, and anything the browser
  extension relays. A localized notice (7 locales; Indonesian uses "Anda") says that sending
  returns in app 2.0 after the PoS migration.
- Balances, history, token scan and the Explorer page read from the servers' RPC (the nginx
  :8585 endpoints the mobile app uses). The list comes from a build-time repository variable,
  never from tracked files. Endpoints are tried in order with a short timeout. When none answers,
  the app shows "can't reach the CointMU servers (campus network or VPN)".
- Every read also works against geth 1.17 after the relaunch (PoS blocks: difficulty 0, no
  `totalDifficulty`, new header fields, no `eth_mining`/`eth_hashrate`/`eth_coinbase`).
- A migration banner from the existing announcement feed, plus a static fallback text when the
  feed is unreachable.

## Non-goals

- Anything for users who stay on 1.10.0. The feed tells them to update.
- Deleting or migrating the local chain data. Any change on MainPoS (2.0).
- Sending in any form, including through a server.

## Anti-goals

- A send that leaves the app by any route, in any state.
- Internal addresses in code, commits, fixtures or PR text.
- A build that ships without the server list: `release.yml` fails when `LEGACY_RPC_URLS` is
  unset or empty.

## Approaches

1. **Chosen: swap the transport at the one choke point.** Every read already goes through
   `callGethRpcRaw` in the main process (renderer relay, extension bridge, explorer index,
   activity scanner, token scan). It now calls a server client with ordered failover and a
   read-method allowlist. Callers keep their signature. The UI hides what only made sense with a
   local node. This is the smallest diff, and the allowlist blocks sends for every caller at once.
2. Point the renderer straight at the servers (fetch from the renderer). Rejected: CORS and CSP
   changes, and the main-process readers (explorer index, scanner, extension) would still need
   their own path.
3. Keep a local geth that syncs from the servers until Jan 5. Rejected: it breaks at the relaunch,
   which is the case 1.11 exists for.

## Decisions (maintainers, Dec 18)

- Version 1.11.0: a behaviour change, not a drop-in fix.
- Fixtures: recorded once from the devnet gateway with read-only `eth_*` calls (done Dec 18: 15
  calls, geth 1.17, chain 19129). The devnet had no transaction in its last 3,000 blocks, so the
  transaction and receipt fixtures are synthetic, built from the geth 1.17 field set and marked
  synthetic.
- `release.yml` fails a 1.11.x build when the repository variable `LEGACY_RPC_URLS` is empty,
  with a message naming it (the MainPoS `BOOTNODE_ENODE` pattern).

## Design

- **Server client (main):**
  - `MAIN_VITE_LEGACY_RPC_URLS` is a comma-separated list of `http(s)://` URLs, validated at
    startup.
  - Calls try the endpoints in order, starting with the last one that answered. Each try has a
    3 s timeout. The first endpoint that answers wins.
  - Only read methods pass, from an explicit allowlist. Everything else, including
    `eth_sendRawTransaction`, every signing method and `admin_*`/`miner_*`, gets a JSON-RPC error.
  - The client publishes reachable/unreachable to the renderer.
- **Startup:**
  - No orphan stop, genesis init, IPC endpoint, geth spawn, priority watcher, node recovery or
    mining controller.
  - `STARTUP_DONE` is sent at once, so the renderer does not wait for a node.
  - The tray has no mining items. Quitting does not wait for geth.
- **UI:**
  - The Mining page, its sidebar item, the mining auto-start banner, the mining log stream and
    the node-only settings (bootnode, sync, data move, resync, priority) are not shown.
  - Every Send button is disabled and shows the notice.
  - The dashboard shows server status instead of node status. When no server answers, a
    full-width "Can't reach the CointMU servers" state replaces the wallet and explorer.
- **Post-merge reads:** parsers accept difficulty 0, a missing `totalDifficulty` and unknown
  header fields. Hashrate shows "—" when the method is missing. The explorer labels a block's
  `miner` as "Block producer".
- **Banner:** the feed banner as today. If the feed is unreachable or not configured, a static
  migration text is shown (7 locales).
- **Version:** 1.11.0 through `npm version` (the script syncs the release files).

## Left to the builder

The exact file split, the names of the new IPC channel and i18n keys, and which node-only
components are removed and which are only unmounted (unmount where the code is shared with 2.0
work).
