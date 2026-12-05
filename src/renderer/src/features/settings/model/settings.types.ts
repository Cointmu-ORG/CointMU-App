import type {
  CloseAction,
  DisplayCurrency,
  LogLevel,
  SyncMode,
} from "@bridge/setting-values";

export interface SettingsStore {
  mnemonic: string | null;
  activeWalletAddress: string | null;
  accounts: { address: string; label: string }[];
  general: {
    launchAtLogin: boolean;
    openInBackground: boolean;
    pushNotifications: boolean;
    notificationSound: boolean;
    currency: DisplayCurrency;
    closeAction: CloseAction;
    confirmQuitWhileBusy: boolean;
  };
  appearance: {
    theme: string;
    accentColor: string;
    density: string;
    animatedTransitions: boolean;
  };
  network: {
    maxPeers: number;
    discovery: boolean;
    listenPort: number;
    syncMode: SyncMode;
    pruneOldState: boolean;
  };
  security: {
    autoLockMinutes: number;
    requireBiometrics: boolean;
  };
  advanced: {
    httpRpc: boolean;
    wsRpc: boolean;
    corsOrigins: string;
    logLevel: LogLevel;
  };
  notifications: {
    transactionAlerts: boolean;
    miningAlerts: boolean;
    securityAlerts: boolean;
    appUpdates: boolean;
  };
}
