/**
 * Triggers an application update check through the main process auto-updater.
 * @returns A promise resolving once the check has been dispatched.
 */
async function checkForUpdates(): Promise<void> {
  await window.api?.updater?.check();
}

/**
 * Starts downloading the available update through the main process auto-updater.
 * @returns A promise resolving once the download has been dispatched.
 */
async function downloadUpdate(): Promise<void> {
  await window.api?.updater?.download();
}

/**
 * Quits the application and installs the downloaded update.
 * @returns A promise resolving once the install has been dispatched.
 */
async function installUpdate(): Promise<void> {
  await window.api?.updater?.install();
}

/**
 * Opens the available release's page in the browser, where a macOS build
 * that cannot update itself is downloaded by hand.
 * @returns A promise resolving once the page has been handed to the browser.
 */
async function openReleasePage(): Promise<void> {
  await window.api?.updater?.openReleasePage();
}

/**
 * Asks the main process whether this build installs updates by hand (macOS
 * builds that are not notarized).
 * @returns Whether it does; false when the bridge is missing.
 */
async function isManualInstallBuild(): Promise<boolean> {
  return (await window.api?.updater?.isManualInstall()) === true;
}

export {
  checkForUpdates,
  downloadUpdate,
  installUpdate,
  isManualInstallBuild,
  openReleasePage,
};
