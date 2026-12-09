/**
 * CI only: an Electron main script that loads the validatorKeys probe from a
 * packaged app.asar (electron-builder --dir, VALIDATOR_KEYS_PROBE=1 build).
 * It proves that electron-builder unpacked the blst .node file and that
 * Electron's main process loads it and the other pinned libraries
 * (docs/node-architecture-2.0.md 3.1). Usage: electron blst-probe.cjs <app.asar>
 */
const { app } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

// The blst prebuilt that npm installs for each shipped platform.
const BLST_PACKAGES = {
  "linux-x64": "blst-linux-x64-gnu",
  "win32-x64": "blst-win32-x64-msvc",
  "darwin-arm64": "blst-darwin-arm64",
};

/** @returns The unpacked .node path; throws when it is missing. */
function findUnpackedBlst(asarPath) {
  const platform = `${process.platform}-${process.arch}`;
  const pkg = BLST_PACKAGES[platform];
  if (pkg === undefined) throw new Error(`No blst package for ${platform}`);
  const dir = path.join(
    `${asarPath}.unpacked`,
    "node_modules",
    "@chainsafe",
    pkg,
  );
  const nodeFile = fs.existsSync(dir)
    ? fs.readdirSync(dir).find((name) => name.endsWith(".node"))
    : undefined;
  if (nodeFile === undefined) throw new Error(`No unpacked .node in ${dir}`);
  return path.join(dir, nodeFile);
}

async function probe(asarPath) {
  const nodeFile = findUnpackedBlst(asarPath);
  const bundle = path.join(asarPath, "out", "main", "validatorKeysProbe.js");
  const summary = await require(bundle).runValidatorKeysProbe();
  return { electron: process.versions.electron, nodeFile, summary };
}

app
  .whenReady()
  .then(() => {
    const asarPath = process.argv.at(-1);
    if (asarPath === undefined || !asarPath.endsWith(".asar")) {
      throw new Error("Usage: electron blst-probe.cjs <path to app.asar>");
    }
    return probe(path.resolve(asarPath));
  })
  .then(
    (result) => {
      console.log(`OK ${JSON.stringify(result)}`);
      app.exit(0);
    },
    (error) => {
      console.error("FAIL", error);
      app.exit(1);
    },
  );
