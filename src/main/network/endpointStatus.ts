import {
  GatewayState,
  type CrossCheckMismatch,
  type GatewayHead,
  type GatewayStatus,
} from "../../bridge/types";
import { bestHead, type Health } from "./endpointHealth";
import { ProbeFailure } from "./gatewayProbe";

/** What the status (design 1.4) is computed from. */
export interface StatusInput {
  readonly health: readonly Health[];
  readonly selected: Health | null;
  readonly hasCandidate: boolean;
  readonly lastOkAtMs: number | null;
  readonly mismatch: CrossCheckMismatch | null;
}

/**
 * The status the banner shows (design 1.4).
 * @param input - Health, selection and the last success.
 * @returns The status.
 */
export function gatewayStatusOf(input: StatusInput): GatewayStatus {
  const { lastOkAtMs, mismatch } = input;
  const endpointId = input.selected?.endpoint.id ?? null;
  const head = headOf(input.selected, input.health);
  if (input.selected !== null || input.hasCandidate)
    return {
      state: GatewayState.CONNECTED,
      endpointId,
      lastOkAtMs,
      mismatch,
      head,
    };
  const failures = input.health.map((h) =>
    h.execution?.isOk === false ? h.execution.failure : null,
  );
  let state: GatewayState = GatewayState.CONNECTING;
  if (failures.includes(ProbeFailure.CHAIN)) state = GatewayState.WRONG_CHAIN;
  else if (lastOkAtMs !== null || failures.includes(ProbeFailure.UNHEALTHY))
    state = GatewayState.LOST;
  else if (failures.every((f) => f === ProbeFailure.NETWORK))
    state = GatewayState.UNREACHABLE;
  return { state, endpointId, lastOkAtMs, mismatch, head };
}

function headOf(
  selected: Health | null,
  health: readonly Health[],
): GatewayHead | null {
  if (!selected?.execution?.isOk) return null;
  const block = selected.execution.head;
  return { block, lagBlocks: bestHead(health) - block };
}

const isSameHead = (a: GatewayHead | null, b: GatewayHead | null) =>
  a?.block === b?.block && a?.lagBlocks === b?.lagBlocks;

export type StatusFeed = ReturnType<typeof createStatusFeed>;

/**
 * Tells listeners about a status only when it differs from the last one.
 * @returns The feed.
 */
export function createStatusFeed() {
  const listeners: ((status: GatewayStatus) => void)[] = [];
  let lastStatus: GatewayStatus | null = null;
  return {
    publish(next: GatewayStatus): void {
      const isChanged =
        lastStatus === null ||
        next.state !== lastStatus.state ||
        next.endpointId !== lastStatus.endpointId ||
        next.mismatch !== lastStatus.mismatch ||
        !isSameHead(next.head, lastStatus.head);
      lastStatus = next;
      if (isChanged) listeners.forEach((listener) => listener(next));
    },
    onStatusChange(listener: (status: GatewayStatus) => void): () => void {
      listeners.push(listener);
      return () => listeners.splice(listeners.indexOf(listener), 1);
    },
  };
}
