<a id="readme-top"></a>

<div align="center">

<img src="docs/assets/banner.svg" alt="CointMU Desktop Client: run a Proof-of-Stake node and manage your wallet in one app" width="100%">

<br>

[![Latest release](https://img.shields.io/github/v/release/Cointmu-ORG/CointMU-App?style=for-the-badge&logo=github&color=3b82f6&label=release)](https://github.com/Cointmu-ORG/CointMU-App/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/Cointmu-ORG/CointMU-App/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/Cointmu-ORG/CointMU-App/actions/workflows/ci.yml)
[![Downloads](https://img.shields.io/github/downloads/Cointmu-ORG/CointMU-App/total?style=for-the-badge&color=10b981&label=downloads)](https://github.com/Cointmu-ORG/CointMU-App/releases)
[![License: MIT](https://img.shields.io/github/license/Cointmu-ORG/CointMU-App?style=for-the-badge&color=a78bfa)](LICENSE)

![Windows](https://img.shields.io/badge/Windows-0078D4?style=flat-square)
![Linux](https://img.shields.io/badge/Linux-FCC624?style=flat-square&logo=linux&logoColor=black)
![macOS](<https://img.shields.io/badge/macOS_(Apple_Silicon)-000000?style=flat-square&logo=apple&logoColor=white>)

**A Proof-of-Stake blockchain node and wallet in a secure, fast Electron app.**<br>
Monitor your node, manage your wallet, and use the CointMU network from one dashboard.

[**Download**](https://github.com/Cointmu-ORG/CointMU-App/releases/latest) ·
[Quick Start](#-quick-start) ·
[Build](#-building-distributables) ·
[Architecture](docs/ARCHITECTURE.md) ·
[Contributing](CONTRIBUTING.md)

</div>

---

## ✨ Features

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>⛓️ Built-in node</h3>
      Ships with geth and runs a full CointMU node for you. Sync progress, peers and recovery are on the dashboard.
    </td>
    <td width="33%" valign="top">
      <h3>📊 Network dashboard</h3>
      Block time measured over recent blocks, the finalized block, peers and recent transactions, all read from the chain.
    </td>
    <td width="33%" valign="top">
      <h3>👛 Wallet</h3>
      Create or import accounts, send and receive, and see tokens and NFTs. Secrets are encrypted at rest.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h3>🔎 Block explorer</h3>
      Browse blocks and transactions, with a local index that shows how blocks are spread across fee recipients.
    </td>
    <td width="33%" valign="top">
      <h3>🧩 Browser extension</h3>
      The companion CointMU Wallet extension connects dApps to the desktop wallet over a local relay.
    </td>
    <td width="33%" valign="top">
      <h3>🌍 7 languages</h3>
      English, Indonesian, German, Spanish, Japanese, Russian and Chinese, with light and dark themes.
    </td>
  </tr>
</table>

## 🧱 Tech Stack

<div align="center">

![Electron](https://img.shields.io/badge/Electron_45-47848F?style=for-the-badge&logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
<br>
![Zustand](https://img.shields.io/badge/Zustand-443E38?style=for-the-badge&logo=react&logoColor=white)
![ethers](https://img.shields.io/badge/ethers.js_6-2535A0?style=for-the-badge&logo=ethereum&logoColor=white)
![Geth](https://img.shields.io/badge/Geth-3C3C3D?style=for-the-badge&logo=ethereum&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)
![Feature-Sliced Design](https://img.shields.io/badge/Feature--Sliced_Design-3193FF?style=for-the-badge)

</div>

## 📦 Download

| Platform                 | Installer                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| **Windows**              | `windows-cointmu-desktop-<version>-installer.exe`                                             |
| **Linux**                | `linux-cointmu-desktop-<version>-installer.AppImage` or `.deb`                                |
| **macOS** (M1 and later) | `macos-cointmu-desktop-<version>-installer.dmg` ([first launch steps](#-installing-on-macos)) |

Grab them from the [latest release](https://github.com/Cointmu-ORG/CointMU-App/releases/latest).

## 🚀 Quick Start

### Prerequisites

- Node.js 24 (pinned in `.nvmrc`)
- npm 12, the exact version pinned in `package.json` `packageManager` and activated through Corepack (Node 24 bundles npm 11, which the project rejects)
- Git
- A `geth` binary placed in the `resources/bin/` directory (`geth.exe` on Windows, `geth` on Linux and macOS)

### Installation (from source)

1. Clone the repository and navigate to the project directory:
   ```bash
   git clone https://github.com/Cointmu-ORG/CointMU-App.git
   cd CointMU-App
   ```
2. Place the platform-appropriate `geth` binary in `resources/bin/`. On Linux and macOS, make it executable:
   ```bash
   chmod +x resources/bin/geth
   ```
3. Configure your environment variables in `.env` based on `.env.example`:
   ```bash
   cp .env.example .env
   ```
4. Switch to Node 24, let Corepack provide the pinned npm, and install dependencies:
   ```bash
   nvm use 24
   corepack enable npm   # after nvm use, so the shim lands in Node 24
   npm install
   ```
   > [!NOTE]
   > npm 12 blocks dependency install scripts unless `package.json` `allowScripts` covers them. If your `~/.npmrc` has a global `allow-scripts=...` line, remove it: npm ignores it in this project and warns on every install. For a global install that needs scripts, pass the flag instead, e.g. `npm install -g --allow-scripts=<pkg> <pkg>`.
5. Start the application in development mode:
   ```bash
   npm run dev
   ```

## 🍎 Installing on macOS

> [!IMPORTANT]
> The macOS app is for Apple Silicon (M1 and later). It is signed ad hoc and not notarized,
> because the project has no Apple Developer ID, so macOS blocks it the first time.

1. Download `macos-cointmu-desktop-<version>-installer.dmg` from the
   [latest release](https://github.com/Cointmu-ORG/CointMU-App/releases/latest), open it, and
   drag CointMU to Applications.
2. Open CointMU. macOS refuses to open it the first time.
3. Allow it in one of two ways:
   - Open System Settings → Privacy & Security, scroll to Security, and click **Open Anyway**
     next to the message about CointMU. Then open CointMU again and confirm.
   - Or, in Terminal:
     ```bash
     xattr -dr com.apple.quarantine /Applications/CointMU.app
     ```

Right-click → Open no longer skips this check on recent macOS versions (macOS 15 and later),
so use one of the two ways above.

> [!NOTE]
> **Updates are manual on macOS.** The app checks for a newer release and shows a notice with a
> button that opens its release page; it never downloads or installs anything itself. To
> update, download the new dmg, quit CointMU, drag the new app to Applications, choose
> Replace, and allow it again as in step 3.
>
> Your wallets, settings and chain data are kept across manual updates. They live in
> `~/Library/Application Support/CointMU`, not inside the app, so replacing the app does not
> touch them.

## 🛠️ Building Distributables

The application is packaged with electron-builder. Each command builds the installer for
the host operating system. Build Windows artifacts on Windows, Linux artifacts on Linux,
and macOS artifacts on macOS.

| Platform | Command               | Output in `dist/`                                     |
| -------- | --------------------- | ----------------------------------------------------- |
| Windows  | `npm run build:win`   | Windows installer                                     |
| Linux    | `npm run build:linux` | Linux packages (such as AppImage or deb)              |
| macOS    | `npm run build:mac`   | Apple Silicon (arm64) app, DMG and zip, signed ad hoc |

The bootnode is baked in at build time from `MAIN_VITE_BOOTNODE_ENODE` (see `.env.example`;
the release workflow reads the `BOOTNODE_ENODE` repository variable). When it is empty the
built-in bootnode in `src/main/geth/bootnode/bootnode.ts` is used. An invalid value is logged and
reported at startup, and the built-in bootnode is used.

<details>
<summary><b>Windows notes</b>: the geth supervisor</summary>

<br>

`npm run build:win` also builds `resources/bin/win/geth-supervisor.exe` from `native/geth-supervisor`,
which runs geth on Windows so that it always stops cleanly. This needs Go (the version in
`native/geth-supervisor/go.mod`). From Linux or macOS, build only the supervisor with
`GOOS=windows GOARCH=amd64 npm run build:geth-supervisor`.

</details>

<details>
<summary><b>macOS notes</b>: ad hoc signing and building geth from source</summary>

<br>

`npm run build:mac` produces an Apple Silicon (arm64) application, DMG and zip in the `dist/`
directory, signed ad hoc (`mac.identity: "-"` in `electron-builder.yml`) and not notarized.

go-ethereum publishes no Apple Silicon build of geth 1.10.26, so `npm run build:geth-mac`
(part of `build:mac`) builds it from the `v1.10.26` tag into `resources/bin/mac/geth`, with
the Go version in `scripts/mac-geth/.go-version` and the Xcode command line tools. The script
fails unless the result matches the sha256 pinned in `scripts/mac-geth/build.sh`, which holds
for the Xcode the release workflow selects. `scripts/mac-geth/check-app.sh <path>/CointMU.app`
checks a packaged app the way the release workflow does.

The release workflow sets `MAIN_VITE_MAC_NOTARIZED=false`, which makes macOS updates
notify-only. A notarized build would set it to `true` to get the normal auto-update back.

</details>

<details>
<summary><b>Continuous integration</b>: the release workflow</summary>

<br>

Continuous integration builds all three platforms automatically through the GitHub Actions
release workflow (`.github/workflows/release.yml`) whenever a `v*` tag is pushed. Running it
by hand (Actions → Release → Run workflow) is a dry run: it builds and checks every
installer, publishes nothing, and keeps the macOS dmg as a workflow artifact.

</details>

## 🩺 Error Reporting and Logs

- **Logs** are always written, sanitized, to `<userData>/logs/`: `main.log` (main and
  renderer, 1 MB) and `geth.log` (node output, 5 MB), each rotated to one `.old` file.
  Settings → Privacy & Diagnostics and the "recovery stopped" banner can open the folder
  or copy recent lines.
- **Error reports** use the Sentry protocol (`@sentry/electron`) and go only to a collector
  whose public key is pinned in the build. Without a DSN the build has no reporting at all.
- **Reporting is on by default (opt-out).** A first-run notice explains it, and nothing is sent
  until the notice is dismissed. Turning it off in Settings deletes unsent reports.

<details>
<summary><b>Details</b>: build configuration, sanitizing, queue and native crashes</summary>

<br>

- Error reporting is configured at build time through `MAIN_VITE_TELEMETRY_DSN` and
  `MAIN_VITE_TELEMETRY_PINS` (see `.env.example`; the release workflow reads the
  `TELEMETRY_DSN` and `TELEMETRY_PINS` repository variables).
- Reports are rebuilt from an allowlist of fields and sanitized (recovery phrases, keys and
  other long hex, ethers error argument values, addresses, IPs, user and host names).
  Unsent reports wait in `<userData>/telemetry-queue/` (at most 5 MB and 30 days, oldest
  dropped first) and are visible in Settings.
- **Native crashes** are sent as an event only (process, reason, exit code); minidumps are
  never uploaded. Crashpad writes the dump to `<userData>/Crashpad/` (`completed/` on
  Linux, `reports/` on Windows, `completed/` + `pending/` on macOS). The SDK reads and
  deletes it as soon as it handles the crash: right away for renderer and child processes,
  or at the next app start for a crash of the main process. Dumps are deleted whether the
  event is sent, dropped (reporting off), over the per-session limit, or older than 30
  days. Builds without a DSN do not start the crash reporter, so they write no dumps.

</details>

## 🧑‍💻 Development Workflow

### Using the Makefile

We provide a professional build system via `Makefile` to streamline development tasks. The available commands are:

| Command               | What it does                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `make dev`            | Starts the development server with hot-module reloading for both the main process and the React renderer.          |
| `make build:win`      | Compiles the application and packages it as a Windows executable.                                                  |
| `make clean`          | Removes all build artifacts, including `out`, `dist`, and `build` directories to ensure a fresh compilation state. |
| `make help` (default) | Displays the list of available commands.                                                                           |

### Running against the PoS devnet

For UI and app testing, `npm run dev` can connect to the PoS devnet (chain 19129, see `devnet/` in CointMU-Node) instead of starting the bundled geth:

```bash
MAIN_VITE_DEVNET=1 \
MAIN_VITE_DEVNET_RPC=http://10.64.24.151:8586 \
MAIN_VITE_DEVNET_BEACON=http://10.64.24.151:8587 \
npm run dev
```

- **Dev runs only.** A packaged build ignores all three variables, even if they were set when it was built. There is no setting in the app to change the URLs, and no default URL: devnet mode stops with an error if either URL is missing or is not a bare `http(s)://host:port`.
- **Endpoint selector.** Every call goes through the endpoint selector in `src/main/network/endpointSelector.ts` (2.0 design, section 1.2). It probes each endpoint at start and every 60 s: `eth_chainId` must be 19129, the node must not be syncing, and its head may be at most 8 blocks behind the best endpoint. It runs the chain check again before it moves to another endpoint. An endpoint that fails waits 30 s before the next probe, then twice as long each time, up to 5 minutes. A call that gets no answer is tried once more on the next endpoint. Execution and beacon calls fail over separately.
- **When the servers fail.** The app no longer quits on a wrong chain. A banner says whether the servers cannot be reached (campus network or ZeroTier only), the connection was lost, or the servers answered for another network. Send and staking buttons are disabled and show the reason, and balances stay on screen greyed out, with the time they were read. A wrong chain is also reported to telemetry, by endpoint id only.
- **No local node.** The bundled geth, the orphan-geth stop and the geth supervisor do not run. Wallet, explorer, token scanner and the renderer's RPC calls all go through the endpoint selector.
- **No extension bridge.** The extension sync server (port 8765) does not start, so the Chrome extension, which only knows chain 1912, never receives devnet data.
- **Separate profile.** User data lives in a folder named after the usual one with `-devnet` added (on Linux, `~/.config/CointMU-devnet`). Keystores, settings and caches never mix with mainnet data.
- **Marker.** The title bar shows `DEVNET 19129`, and the sidebar names the devnet instead of CointMU Mainnet.
- **Beacon API.** Main reads the beacon node through a small read-only client (`src/main/beacon/beaconClient.ts`). It supports the chain spec (slot length), validators, balances, liveness, rewards and duties. The renderer calls it through `window.api.beacon` and never fetches the beacon node directly. A beacon endpoint is used only after its genesis validators root and deposit contract match the profile. While the profile's chain config is still a placeholder, nothing can match, so beacon reads fail and the staking view shows an error.
- **Network profiles.** Devnet mode is the `devnet` profile in `src/main/network/` (2.0 design, section 1.1). A build with `MAIN_VITE_QA_DEVNET=1` is an internal QA build that runs only the devnet profile, on the gateways in `MAIN_VITE_DEVNET_GATEWAYS`. It reaches them over HTTPS through a separate Electron session that accepts only the pinned SPKI keys, and it refuses to start if that list is empty. A QA build does not start the explorer index yet (phase 6). The release workflow never sets that flag. Gateway lists (`MAIN_VITE_MAINNET_GATEWAYS`, `MAIN_VITE_DEVNET_GATEWAYS`) are baked in at build time and are not read from the environment at runtime.

The devnet only accepts connections from the campus LAN.

### Release Workflow

```bash
node scripts/bump-version.js <bump-type> <codename> [npm-version-flags]
```

`<bump-type>` is anything `npm version` accepts: `major`, `minor`, `patch`, `premajor`, `preminor`, `prepatch`, `prerelease`, or an explicit version.

**Examples:**

```bash
# Bump the patch version (e.g., from 1.6.16 to 1.6.17)
node scripts/bump-version.js patch Siren

# Start a beta prerelease (e.g., to 1.7.0-beta.0)
node scripts/bump-version.js preminor Siren --preid=beta
```

<details>
<summary><b>How the release script works</b></summary>

<br>

Releases run through `scripts/bump-version.js`, a thin wrapper around `npm version`. It refuses to run off `main` or behind `origin/main`, then `npm version` builds the app (`preversion`), bumps `package.json` and `package-lock.json`, stamps the codename and the `Makefile` version (`version` hook, `scripts/sync-release-files.js`), and creates the release commit and annotated `v*` tag. The script pushes the commit and tag atomically. If anything fails after the commit was created, it deletes the tag and resets to the starting commit, so a failed release leaves nothing behind locally.

</details>

## 🤝 Community and Contributing

We welcome contributions. Please review the following documents before getting involved:

|                                          |                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------- |
| 📘 [Contributing Guide](CONTRIBUTING.md) | How to set up the project, run the local Geth node, and submit pull requests. |
| 💬 [Code of Conduct](CODE_OF_CONDUCT.md) | The standards we uphold in our community.                                     |
| 🔒 [Security Policy](SECURITY.md)        | How to report vulnerabilities responsibly.                                    |

## 📄 License

This project is licensed under the terms of the [MIT License](LICENSE).

<div align="center">
<br>
<sub>Made with ⛏️ by the CointMU community</sub>
<br><br>
<a href="#readme-top">Back to top ↑</a>
</div>
