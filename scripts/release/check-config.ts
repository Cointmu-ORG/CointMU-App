/**
 * Release gate: refuses to build a 2.0 release without the 1912 values.
 * REQUIRE_CONFIG=1 (a pushed tag) fails; otherwise (a dry run) it only warns.
 * Run by .github/workflows/release.yml with the repository variables.
 */
import { MAINNET } from "../../src/main/network/networkProfiles";
import { findReleaseProblems } from "./release-config";

const isRequired = process.env.REQUIRE_CONFIG === "1";
const problems = findReleaseProblems({
  profile: MAINNET,
  gateways: process.env.MAINNET_GATEWAYS,
  enodes: process.env.BOOTNODE_ENODE,
  enrs: process.env.BOOTNODE_ENR,
});

for (const problem of problems) {
  console.log(`::${isRequired ? "error" : "warning"}::${problem}`);
}
if (problems.length === 0) console.log("The build has every 1912 value.");
if (problems.length > 0 && isRequired) process.exitCode = 1;
