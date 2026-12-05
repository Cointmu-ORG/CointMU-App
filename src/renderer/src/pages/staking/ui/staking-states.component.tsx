import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { CircleX, RefreshCw } from "lucide-react";
import type { BeaconChainHead } from "@bridge/beacon";
import { Button, Card, Notice, Skeleton, SkeletonCard } from "@/shared/ui";

const PERCENT = 100;
const PERCENT_DECIMALS = 1;
const STAT_TILES = 4;

/** Shared / Loading: the page's shape while the first read runs. */
export function StakingLoading(): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <div
      className="space-y-5"
      aria-busy="true"
      aria-label={t("staking:state.loading")}
    >
      <Skeleton className="h-52 w-full rounded-2xl" />
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {Array.from({ length: STAT_TILES }, (_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
    </div>
  );
}

/** Shared / Node still syncing: progress of the beacon node, staking held. */
export function StakingSyncing({
  head,
}: {
  head: BeaconChainHead;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const target = head.headSlot + head.syncDistance;
  const ratio = target === 0 ? 0 : head.headSlot / target;
  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-gradient-to-br from-slate-800 to-slate-950 p-7 text-white">
        <p className="text-xs font-bold tracking-wider uppercase text-amber-300">
          {t("staking:state.syncingLabel")}
        </p>
        <p className="mt-3 text-5xl font-bold font-mono">
          {(ratio * PERCENT).toFixed(PERCENT_DECIMALS)}
          <span className="text-xl text-white/60">%</span>
        </p>
        <p className="mt-3 text-sm text-white/70">
          {t("staking:state.syncingBody")}
        </p>
        <div
          className="mt-4 h-1.5 rounded-full bg-white/10"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={PERCENT}
          aria-valuenow={Math.round(ratio * PERCENT)}
        >
          <div
            className="h-full rounded-full bg-emerald-400"
            style={{ width: `${ratio * PERCENT}%` }}
          />
        </div>
        <p className="mt-3 text-xs font-mono text-white/50">
          {t("staking:state.syncingSlots", {
            slot: head.headSlot.toLocaleString(),
            target: target.toLocaleString(),
          })}
        </p>
      </section>
      <Notice tone="info" title={t("staking:state.poolKeepsEarningTitle")}>
        {t("staking:state.poolKeepsEarningBody")}
      </Notice>
    </div>
  );
}

/** Shared / Error loading staking: what failed, and a retry. */
export function StakingError({
  detail,
  onRetry,
}: {
  detail: string;
  onRetry: () => void;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <Card className="flex flex-col items-center text-center py-12">
      <span className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/50 flex items-center justify-center">
        <CircleX className="w-6 h-6 text-red-500" aria-hidden="true" />
      </span>
      <h2 className="mt-5 text-lg font-bold text-slate-800 dark:text-gray-100">
        {t("staking:state.errorTitle")}
      </h2>
      <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-gray-400">
        {t("staking:state.errorBody")}
      </p>
      <code className="mt-3 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-gray-800 text-xs">
        {detail}
      </code>
      <Button
        className="mt-5"
        leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
        onClick={onRetry}
      >
        {t("staking:state.retry")}
      </Button>
    </Card>
  );
}

/** Shared / Node offline: the node is unreachable; last known read time. */
export function StakingNodeOffline({
  lastReadAt,
  onRetry,
}: {
  lastReadAt: number | null;
  onRetry: () => void;
}): JSX.Element {
  const { t, i18n } = useTranslation(["staking"]);
  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-gradient-to-br from-slate-800 to-slate-950 p-7 text-white">
        <p className="text-xs font-bold tracking-wider uppercase text-red-300">
          {t("staking:state.offlineLabel")}
        </p>
        <h2 className="mt-3 text-2xl font-bold">
          {t("staking:state.offlineTitle")}
        </h2>
        <p className="mt-2 text-sm text-white/70">
          {lastReadAt === null
            ? t("staking:state.offlineNever")
            : t("staking:state.offlineSince", {
                time: new Date(lastReadAt).toLocaleTimeString(i18n.language),
              })}
        </p>
        <Button
          variant="success"
          className="mt-5"
          leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
          onClick={onRetry}
        >
          {t("staking:state.retry")}
        </Button>
      </section>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Notice
          tone="success"
          title={t("staking:state.delegationsKeepEarningTitle")}
        >
          {t("staking:state.delegationsKeepEarningBody")}
        </Notice>
        <Notice tone="danger" title={t("staking:state.soloOfflineTitle")}>
          {t("staking:state.soloOfflineBody")}
        </Notice>
      </div>
    </div>
  );
}
