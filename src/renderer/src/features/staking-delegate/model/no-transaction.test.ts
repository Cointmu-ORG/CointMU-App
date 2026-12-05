import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const RENDERER = resolve(__dirname, "../../..");
/** Every slice a staking screen runs code from. */
const STAKING_SLICES = [
  "entities/staking-pool",
  "entities/validator",
  "features/staking-delegate",
  "features/staking-validator",
  "pages/staking",
];
const SOURCE = /\.tsx?$/;
const TEST = /\.test\.tsx?$/;
/** Ways the app signs or sends: key access, ethers signers, the send flow. */
const SIGNING = [
  /\bethers\b/,
  /\bWallet\(/,
  /sendTransaction|signTransaction|eth_send/,
  /revealPrivateKey|resolveWallet|decrypt\(/,
  /executeNativeTransfer|executeErc20Transfer/,
  /@\/features\/wallet/,
];
/** The only node RPC call staking makes: a balance read. */
const READ_ONLY_RPC = new Set(["eth_getBalance"]);
const RPC_CALL = /\bcall\(\s*"([^"]+)"/g;

function stakingSources(): { path: string; text: string }[] {
  return STAKING_SLICES.flatMap((slice) => {
    const dir = join(RENDERER, slice);
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((file) => SOURCE.test(file) && !TEST.test(file))
      .map((file) => ({
        path: `${slice}/${file}`,
        text: readFileSync(join(dir, file), "utf8"),
      }));
  });
}

describe("staking code paths send no transaction", () => {
  const sources = stakingSources();

  it("reads the staking slices", () => {
    expect(sources.length).toBeGreaterThan(STAKING_SLICES.length);
  });

  it("never touches keys, signers or the send flow", () => {
    const hits = sources.flatMap(({ path, text }) =>
      SIGNING.filter((pattern) => pattern.test(text)).map(
        (pattern) => `${path}: ${pattern}`,
      ),
    );

    expect(hits).toEqual([]);
  });

  it("makes read-only RPC calls only", () => {
    const methods = sources.flatMap(({ text }) =>
      [...text.matchAll(RPC_CALL)].map(([, method]) => method),
    );

    expect(methods.filter((m) => !READ_ONLY_RPC.has(m))).toEqual([]);
  });
});
