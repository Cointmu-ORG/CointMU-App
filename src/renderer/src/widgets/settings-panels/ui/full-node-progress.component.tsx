import { useEffect, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  ClientSyncState,
  type DownloadProgress,
  type FullNodeProgress,
  type GethSync,
  type NimbusSync,
  type NodeSync,
} from "@bridge/node-progress";
import { getFullNodeProgress } from "@/shared/api";

const POLL_INTERVAL_MS = 2_000;
const PERCENT_MAX = 100;
const BYTES_PER_MB = 1_000_000;
/** Nimbus needs this many peers to pass a long gap without blocks (#258). */
const NIMBUS_GAP_PEERS = 3;
const CLIENT_NAME = { geth: "geth", nimbus: "Nimbus" } as const;

/**
 * Follows what main says about the full node while the caller is mounted.
 * @param isFull - Whether full mode runs; light mode asks nothing.
 * @returns The progress; null in light mode, before the first answer and
 *   after a failed start.
 */
export function useFullNodeProgress(isFull: boolean): FullNodeProgress | null {
  const [progress, setProgress] = useState<FullNodeProgress | null>(null);
  useEffect(() => {
    if (!isFull) return;
    let isActive = true;
    const poll = async (): Promise<void> => {
      try {
        const next = await getFullNodeProgress();
        if (isActive) setProgress(next);
      } catch (err) {
        console.error("[node-mode] Progress read failed", err);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      isActive = false;
      clearInterval(timer);
      setProgress(null);
    };
  }, [isFull]);
  return progress;
}

/** @returns Writes numbers in the app language; 99.99 percent stays below 100. */
function useNumberFormat(): (value: number) => string {
  const { i18n } = useTranslation();
  return new Intl.NumberFormat(i18n.language, {
    maximumFractionDigits: 1,
    roundingMode: "floor",
  }).format;
}

function ProgressBar({
  label,
  percent,
}: {
  readonly label: string;
  readonly percent: number;
}): JSX.Element {
  return (
    <div
      className="mt-1.5 h-1 w-full rounded-full bg-slate-100 dark:bg-gray-800 overflow-hidden"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={PERCENT_MAX}
      aria-valuenow={Math.floor(percent)}
    >
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out motion-reduce:transition-none"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

function DownloadLine({
  download,
}: {
  readonly download: DownloadProgress;
}): JSX.Element {
  const { t } = useTranslation();
  const format = useNumberFormat();
  const { receivedBytes, totalBytes } = download;
  const client = CLIENT_NAME[download.client];
  const percent = Math.floor((receivedBytes / totalBytes) * PERCENT_MAX);
  return (
    <div>
      <p>
        {t("settings:networkSettings.nodeMode.progress.downloading", {
          client,
          percent: format(percent),
          received: format(Math.floor(receivedBytes / BYTES_PER_MB)),
          total: format(Math.ceil(totalBytes / BYTES_PER_MB)),
        })}
      </p>
      <ProgressBar label={client} percent={percent} />
    </div>
  );
}

/** One client: its state, its peers when known, and a bar while it syncs. */
function ClientLine({
  client,
  text,
  sync,
}: {
  readonly client: string;
  readonly text: string;
  readonly sync: GethSync | NimbusSync;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <div>
      <p className="flex flex-wrap justify-between gap-x-4">
        <span>{text}</span>
        {sync.peers !== null && (
          <span>
            {t("settings:networkSettings.nodeMode.progress.peers", {
              count: sync.peers,
            })}
          </span>
        )}
      </p>
      {sync.percent !== null && (
        <ProgressBar label={client} percent={sync.percent} />
      )}
    </div>
  );
}

function SyncLines({ sync }: { readonly sync: NodeSync }): JSX.Element {
  const { t } = useTranslation();
  const format = useNumberFormat();
  const { geth, nimbus } = sync;

  const idleText = (state: ClientSyncState, client: string): string => {
    if (state === ClientSyncState.WAITING) {
      return t("settings:networkSettings.nodeMode.progress.gethWaiting");
    }
    return state === ClientSyncState.SYNCED
      ? t("settings:networkSettings.nodeMode.progress.synced", { client })
      : t("settings:networkSettings.nodeMode.progress.unreadable", { client });
  };
  const gethText =
    geth.state === ClientSyncState.SYNCING
      ? t("settings:networkSettings.nodeMode.progress.gethSyncing", {
          percent: format(geth.percent ?? 0),
          current: format(geth.currentBlock ?? 0),
          target: format(geth.targetBlock ?? 0),
        })
      : idleText(geth.state, CLIENT_NAME.geth);
  // The percent restarts at 0 with each app start, the slots do not.
  const nimbusText =
    nimbus.state === ClientSyncState.SYNCING
      ? t("settings:networkSettings.nodeMode.progress.nimbusSyncing", {
          percent: format(nimbus.percent ?? 0),
          count: nimbus.slotsBehind ?? 0,
          slots: format(nimbus.slotsBehind ?? 0),
        })
      : idleText(nimbus.state, CLIENT_NAME.nimbus);

  return (
    <>
      <ClientLine client={CLIENT_NAME.geth} text={gethText} sync={geth} />
      <ClientLine client={CLIENT_NAME.nimbus} text={nimbusText} sync={nimbus} />
    </>
  );
}

/** @returns The step's name; null for a download, whose line has it. */
function useStepText(progress: FullNodeProgress): string | null {
  const { t } = useTranslation();
  switch (progress.step) {
    case "preparing":
      return t("settings:networkSettings.nodeMode.progress.preparing");
    case "downloading":
      return null;
    case "starting-geth":
      return t("settings:networkSettings.nodeMode.progress.startingGeth");
    case "starting-nimbus":
      return t("settings:networkSettings.nodeMode.progress.startingNimbus");
    case "syncing":
      return progress.sync === null
        ? t("settings:networkSettings.nodeMode.progress.checking")
        : t("settings:networkSettings.nodeMode.progress.syncing");
    case "ready":
      return t("settings:networkSettings.nodeMode.progress.ready");
  }
}

/** @returns What stands still, as sentences; empty while all moves. */
function useStallTexts(progress: FullNodeProgress): readonly string[] {
  const { t } = useTranslation();
  if (progress.step === "syncing") {
    if (progress.sync === null) return [];
    const { geth, nimbus } = progress.sync;
    const stalled = (client: string): string =>
      t("settings:networkSettings.nodeMode.progress.stalledSync", { client });
    const hasFewPeers =
      nimbus.peers !== null && nimbus.peers < NIMBUS_GAP_PEERS;
    return [
      ...(geth.isStalled ? [stalled(CLIENT_NAME.geth)] : []),
      ...(nimbus.isStalled ? [stalled(CLIENT_NAME.nimbus)] : []),
      ...(nimbus.isStalled && hasFewPeers
        ? [t("settings:networkSettings.nodeMode.progress.stalledFewPeers")]
        : []),
    ];
  }
  if (!("isStalled" in progress) || !progress.isStalled) return [];
  return [
    progress.step === "downloading"
      ? t("settings:networkSettings.nodeMode.progress.stalledDownload")
      : t("settings:networkSettings.nodeMode.progress.stalledStart"),
  ];
}

/**
 * What the full node does on its way to serving the app's reads (#260).
 * @param props - The progress from useFullNodeProgress.
 * @returns The step, its numbers, and a notice when nothing moves.
 */
export function FullNodeProgressBlock({
  progress,
}: {
  readonly progress: FullNodeProgress;
}): JSX.Element {
  const { t } = useTranslation();
  const stepText = useStepText(progress);
  const stallTexts = useStallTexts(progress);
  return (
    <div className="p-4 space-y-3 text-xs text-slate-500 dark:text-gray-400">
      {/* Live: the step and a stall. The numbers change too often to read out. */}
      <div role="status" className="space-y-1">
        {stepText !== null && (
          <p className="font-bold text-slate-700 dark:text-gray-200">
            {stepText}
          </p>
        )}
        {stallTexts.map((text) => (
          <p key={text} className="text-amber-700 dark:text-amber-400">
            {text}
          </p>
        ))}
      </div>
      {progress.step === "downloading" && (
        <DownloadLine download={progress.download} />
      )}
      {progress.step === "syncing" && progress.sync !== null && (
        <SyncLines sync={progress.sync} />
      )}
      {progress.step !== "ready" && (
        <p>{t("settings:networkSettings.nodeMode.progress.readsOnServers")}</p>
      )}
    </div>
  );
}
