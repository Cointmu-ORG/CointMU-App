import { app, dialog } from "electron";
import { existsSync } from "node:fs";
import { join } from "path";
import { initLogging } from "../diagnostics/logging";
import { initErrorReporting } from "../diagnostics/errorReporting";
import {
  DEVNET_USER_DATA_SUFFIX,
  DevnetConfigError,
  resolveDevnetConfig,
  setDevnetConfig,
} from "../devnet/devnetConfig";

// Before logging and the store touch userData: a devnet session keeps its
// logs, keystores, settings and caches in a separate "-devnet" profile.
try {
  const devnet = resolveDevnetConfig(app.isPackaged, {
    MAIN_VITE_DEVNET: import.meta.env.MAIN_VITE_DEVNET,
    MAIN_VITE_DEVNET_RPC: import.meta.env.MAIN_VITE_DEVNET_RPC,
    MAIN_VITE_DEVNET_BEACON: import.meta.env.MAIN_VITE_DEVNET_BEACON,
  });
  if (devnet !== null) {
    app.setPath("userData", app.getPath("userData") + DEVNET_USER_DATA_SUFFIX);
  }
  setDevnetConfig(devnet);
} catch (err) {
  if (!(err instanceof DevnetConfigError)) throw err;
  dialog.showErrorBox("CointMU devnet mode", err.message);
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
