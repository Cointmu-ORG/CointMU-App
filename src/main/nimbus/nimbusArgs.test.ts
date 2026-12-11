import { describe, expect, it } from "vitest";
import type { NodeFiles } from "../node/nodeFiles";
import { buildNimbusArgs, type NimbusArgsOptions } from "./nimbusArgs";

const FILES: NodeFiles = {
  networkDir: "/n/chain-config/devnet",
  genesisJsonPath: "/n/chain-config/devnet/genesis.json",
  bootEnrPath: "/n/chain-config/devnet/boot_enr.yaml",
  jwtPath: "/n/jwt.hex",
  keymanagerTokenPath: "/n/keymanager.token",
  nimbusDataDir: "/n/nimbus",
  holdDir: "/n/hold",
};
const ENR_A = "enr:-AAAA";
const ENR_B = "enr:-BBBB";
const WALLET = "0x00000000000000000000000000000000000000aa";

const OPTIONS: NimbusArgsOptions = {
  files: FILES,
  authRpcPort: 8551,
  ports: { p2p: 9000, quic: 9001, rest: 5052, keymanager: 5053 },
  bootstrapEnrs: [ENR_A, ENR_B],
  feeRecipient: WALLET,
  checkpoint: null,
};

describe("buildNimbusArgs", () => {
  it("runs the profile's network with the shared JWT against local geth", () => {
    const args = buildNimbusArgs(OPTIONS);

    expect(args).toContain("--network=/n/chain-config/devnet");
    expect(args).toContain("--data-dir=/n/nimbus");
    expect(args).toContain("--el=http://127.0.0.1:8551");
    expect(args).toContain("--jwt-secret=/n/jwt.hex");
  });

  it("listens for P2P on the scanned ports with NAT off", () => {
    const args = buildNimbusArgs(OPTIONS);

    expect(args).toContain("--tcp-port=9000");
    expect(args).toContain("--udp-port=9000");
    expect(args).toContain("--quic-port=9001");
    expect(args).toContain("--nat=none");
  });

  it("binds REST and the token-protected keymanager to loopback on their own ports", () => {
    const args = buildNimbusArgs(OPTIONS);

    expect(args).toEqual(
      expect.arrayContaining([
        "--rest",
        "--rest-address=127.0.0.1",
        "--rest-port=5052",
        "--keymanager",
        "--keymanager-address=127.0.0.1",
        "--keymanager-port=5053",
        "--keymanager-token-file=/n/keymanager.token",
      ]),
    );
    expect(args.join(" ")).not.toContain("0.0.0.0");
  });

  it("pays the wallet and uses no builder", () => {
    const args = buildNimbusArgs(OPTIONS);

    expect(args).toContain(`--suggested-fee-recipient=${WALLET}`);
    expect(args).toContain("--payload-builder=false");
  });

  it("passes one --bootstrap-node per ENR", () => {
    const args = buildNimbusArgs(OPTIONS);

    expect(args.filter((arg) => arg.startsWith("--bootstrap-node="))).toEqual([
      `--bootstrap-node=${ENR_A}`,
      `--bootstrap-node=${ENR_B}`,
    ]);
  });

  it("never passes --doppelganger-detection (N10: default on)", () => {
    const args = buildNimbusArgs(OPTIONS);

    expect(args.some((arg) => arg.startsWith("--doppelganger-detection"))).toBe(
      false,
    );
  });

  it("leaves out the fee recipient without a wallet", () => {
    const args = buildNimbusArgs({ ...OPTIONS, feeRecipient: null });

    expect(
      args.some((arg) => arg.startsWith("--suggested-fee-recipient")),
    ).toBe(false);
  });

  it("adds the checkpoint options with a checkpoint", () => {
    const args = buildNimbusArgs({
      ...OPTIONS,
      checkpoint: { url: "http://127.0.0.1:40123", blockRoot: "0xabc" },
    });

    expect(args).toContain("--external-beacon-api-url=http://127.0.0.1:40123");
    expect(args).toContain("--trusted-block-root=0xabc");
  });

  it("adds no checkpoint options without a checkpoint", () => {
    const args = buildNimbusArgs(OPTIONS);

    expect(
      args.some((arg) => arg.startsWith("--external-beacon-api-url")),
    ).toBe(false);
    expect(args.some((arg) => arg.startsWith("--trusted-block-root"))).toBe(
      false,
    );
  });
});
