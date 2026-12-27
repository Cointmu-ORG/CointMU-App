import { SyncStallStep } from "../../../bridge/types";

export const SYNC_POLL_INTERVAL_MS = 30_000;
/** How long the sync may stand still, with a target and peers, before each step. */
export const STALL_WINDOW_MS = 300_000;
/** How long a running geth may leave every check unanswered before the user hears of it. */
export const NO_ANSWER_WINDOW_MS = 900_000;
/** A longer gap between two polls means that the computer slept. */
const MAX_POLL_GAP_MS = 2 * SYNC_POLL_INTERVAL_MS;

/** One reading of the local node's sync. */
export type SyncProgress =
  /** The node is in sync. */
  | { readonly state: "ok" }
  /** geth has nothing to fetch: it waits for Nimbus, or fetches headers. */
  | { readonly state: "waiting" }
  /** geth did not answer the last check. */
  | { readonly state: "silent" }
  | {
      readonly state: "behind";
      /** Changes whenever the sync moves. */
      readonly progressKey: string;
      readonly peers: number;
    };

export interface SyncStallWatchdogDeps {
  readonly isGethRunning: () => boolean;
  /**
   * True while recovery (#99/#42), a chain data move or a resync owns the
   * node lifecycle; the watchdog then neither counts nor restarts.
   */
  readonly isLifecycleBusy: () => boolean;
  /** The local node's progress, or null when the last check does not tell. */
  readonly readProgress: () => SyncProgress | null;
  readonly reregisterPeers: () => Promise<void>;
  /**
   * Restarts geth through the shared restart path (nodeRestart).
   * @returns False when the restart was skipped.
   */
  readonly restartNode: () => boolean;
  /** Called only when the step changes. */
  readonly broadcast: (step: SyncStallStep | null) => void;
}

/**
 * Detects a stalled sync — a target ahead, at least one peer, and nothing
 * that has moved for STALL_WINDOW_MS — and escalates one step per window:
 * re-register the static peers, restart geth, then ask the user to resync.
 * It restarts once per sync and never resyncs by itself. Only answers count:
 * a missing one, or time without polls, starts the window again. A geth that
 * runs but stays silent for NO_ANSWER_WINDOW_MS is only reported. Zero peers
 * is left to the peer watchdog (#59).
 */
export class SyncStallWatchdog {
  private step: SyncStallStep | null = null;
  private lastKey: string | null = null;
  private stillSinceMs = 0;
  /** The first check in a row that geth did not answer. */
  private silentSinceMs: number | null = null;
  private lastPollMs = 0;
  /** Stays set until the node is in sync, so a bad sync cannot loop. */
  private hasRestarted = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly deps: SyncStallWatchdogDeps) {}

  /** Starts polling without keeping the process alive; repeated calls are ignored. */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), SYNC_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  /** @returns The step under way, or null while sync is healthy. */
  getStep(): SyncStallStep | null {
    return this.step;
  }

  /** Runs one poll. */
  async tick(nowMs = Date.now()): Promise<void> {
    const hasSlept = nowMs - this.lastPollMs > MAX_POLL_GAP_MS;
    this.lastPollMs = nowMs;
    if (this.deps.isLifecycleBusy()) {
      this.restartClock(nowMs);
      this.setStep(null);
      return;
    }
    if (hasSlept) return this.restartClock(nowMs);
    // Geth restarting (our own step b included): pause, keep the step.
    if (!this.deps.isGethRunning()) {
      this.endSilence();
      return this.restartClock(nowMs);
    }
    const progress = this.deps.readProgress();
    if (progress?.state === "silent") return this.followSilence(nowMs);
    this.endSilence();
    // No answer proves nothing, and a waiting geth may be fetching headers.
    if (progress === null || progress.state === "waiting")
      return this.restartClock(nowMs);
    if (progress.state === "ok") {
      this.hasRestarted = false;
      this.restartClock(nowMs);
      this.setStep(null);
      return;
    }
    await this.followSync(progress, nowMs);
  }

  private async followSync(
    { progressKey, peers }: Extract<SyncProgress, { state: "behind" }>,
    nowMs: number,
  ): Promise<void> {
    const isFirstReading = this.lastKey === null;
    const hasMoved = !isFirstReading && progressKey !== this.lastKey;
    if (isFirstReading || hasMoved || peers < 1) {
      this.lastKey = progressKey;
      this.stillSinceMs = nowMs;
      if (!isFirstReading) this.setStep(null);
      return;
    }
    if (nowMs - this.stillSinceMs >= STALL_WINDOW_MS)
      await this.escalate(nowMs);
  }

  private nextStep(): SyncStallStep {
    if (this.step === null) return SyncStallStep.REREGISTER_PEERS;
    return this.hasRestarted
      ? SyncStallStep.NEEDS_RESYNC
      : SyncStallStep.RESTART_NODE;
  }

  private async escalate(nowMs: number): Promise<void> {
    if (this.step === SyncStallStep.NEEDS_RESYNC) return;
    const next = this.nextStep();
    this.stillSinceMs = nowMs;
    this.setStep(next);
    if (next === SyncStallStep.REREGISTER_PEERS) {
      await this.deps.reregisterPeers();
    } else if (next === SyncStallStep.RESTART_NODE) {
      this.lastKey = null;
      this.hasRestarted = this.deps.restartNode();
    }
  }

  /** Only tells the user: silence proves no stall and no bad data. */
  private followSilence(nowMs: number): void {
    const sinceMs = this.silentSinceMs ?? nowMs;
    this.restartClock(nowMs);
    this.silentSinceMs = sinceMs;
    if (nowMs - sinceMs >= NO_ANSWER_WINDOW_MS)
      this.setStep(SyncStallStep.NO_ANSWER);
  }

  private endSilence(): void {
    this.silentSinceMs = null;
    if (this.step === SyncStallStep.NO_ANSWER) this.setStep(null);
  }

  private restartClock(nowMs: number): void {
    this.lastKey = null;
    this.stillSinceMs = nowMs;
    this.silentSinceMs = null;
  }

  private setStep(step: SyncStallStep | null): void {
    if (step === this.step) return;
    this.step = step;
    console.warn(`[sync] Stall step: ${step ?? "cleared"}`);
    this.deps.broadcast(step);
  }
}
