import { app, dialog } from "electron";
import { existsSync } from "node:fs";
import { join } from "path";
import { initLogging } from "../diagnostics/logging";
import { initErrorReporting } from "../diagnostics/errorReporting";
import { setDevnetConfig } from "../network/devnetConfig";
import {
  resolveActiveNetwork,
  setActiveProfile,
} from "../network/activeNetwork";
import { NetworkConfigError } from "../network/networkConfigError";

// Before logging and the store touch userData: each network profile keeps its
// logs, keystores, settings and caches in its own userData folder.
try {
  const { profile, devnetEndpoint } = resolveActiveNetwork(app.isPackaged, {
    MAIN_VITE_DEVNET: import.meta.env.MAIN_VITE_DEVNET,
    MAIN_VITE_DEVNET_RPC: import.meta.env.MAIN_VITE_DEVNET_RPC,
    MAIN_VITE_DEVNET_BEACON: import.meta.env.MAIN_VITE_DEVNET_BEACON,
    MAIN_VITE_QA_DEVNET: import.meta.env.MAIN_VITE_QA_DEVNET,
    MAIN_VITE_MAINNET_GATEWAYS: import.meta.env.MAIN_VITE_MAINNET_GATEWAYS,
    MAIN_VITE_DEVNET_GATEWAYS: import.meta.env.MAIN_VITE_DEVNET_GATEWAYS,
  });
  if (profile.userDataSuffix !== "") {
    app.setPath("userData", app.getPath("userData") + profile.userDataSuffix);
  }
  setActiveProfile(profile);
  setDevnetConfig(devnetEndpoint);
} catch (err) {
  if (!(err instanceof NetworkConfigError)) throw err;
  dialog.showErrorBox("CointMU network settings", err.message);
  app.exit(1);
}

// index.ts imports this first. Modules such as geth/process/ports read
// process.env or log at load time, and imports evaluate before the importing
// module's body, so logging, error reporting and .env must start here to stay
// ahead of that code.
initLogging();
initErrorReporting();

// A packaged app ships no .env (electron-builder.yml excludes it); its runtime
// overrides come from the process environment. loadEnvFile keeps variables that
// are already set, so CI's GETH_NETWORK_ID wins over .env; it throws on a
// missing file, hence the guard.
if (!app.isPackaged) {
  const envFile = join(app.getAppPath(), ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}
