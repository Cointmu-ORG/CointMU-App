import type { NimbusPorts } from "../geth/process/ports";
import type { NodeFiles } from "../node/nodeFiles";

const LOCALHOST_ADDR = "127.0.0.1";

export interface NimbusCheckpoint {
  /** Where Nimbus downloads the finalized state (phase 10b: loopback proxy). */
  readonly url: string;
  /** The finalized block root two gateways agreed on. */
  readonly blockRoot: string;
}

export interface NimbusArgsOptions {
  readonly files: NodeFiles;
  /** geth's engine API port. */
  readonly authRpcPort: number;
  readonly ports: NimbusPorts;
  readonly bootstrapEnrs: readonly string[];
  /** The wallet address (N17); null leaves the option out. */
  readonly feeRecipient: string | null;
  readonly checkpoint: NimbusCheckpoint | null;
}

/**
 * `nimbus_beacon_node` arguments (design 2.3, Nimbus 26.11.2 options). The
 * validator runs in the beacon node (O5). Doppelganger detection is never
 * passed, so it stays at its default, on (N10).
 * @param opts - See NimbusArgsOptions.
 * @returns The argument list, without the binary.
 */
export function buildNimbusArgs(opts: NimbusArgsOptions): string[] {
  const { files, ports } = opts;
  return [
    `--network=${files.networkDir}`,
    `--data-dir=${files.nimbusDataDir}`,
    `--el=http://${LOCALHOST_ADDR}:${opts.authRpcPort}`,
    `--jwt-secret=${files.jwtPath}`,
    // Nimbus must never wait for an answer on a terminal it does not have.
    "--non-interactive",
    `--tcp-port=${ports.p2p}`,
    `--udp-port=${ports.p2p}`,
    `--quic-port=${ports.quic}`,
    "--nat=none",
    "--rest",
    `--rest-address=${LOCALHOST_ADDR}`,
    `--rest-port=${ports.rest}`,
    "--keymanager",
    `--keymanager-address=${LOCALHOST_ADDR}`,
    `--keymanager-port=${ports.keymanager}`,
    `--keymanager-token-file=${files.keymanagerTokenPath}`,
    "--payload-builder=false",
    ...opts.bootstrapEnrs.map((enr) => `--bootstrap-node=${enr}`),
    ...(opts.feeRecipient === null
      ? []
      : [`--suggested-fee-recipient=${opts.feeRecipient}`]),
    ...(opts.checkpoint === null
      ? []
      : [
          `--external-beacon-api-url=${opts.checkpoint.url}`,
          `--trusted-block-root=${opts.checkpoint.blockRoot}`,
        ]),
  ];
}
