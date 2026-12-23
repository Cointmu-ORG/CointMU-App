import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { DerivedAccount } from "@/entities/account";
import {
  useStakingSnapshot,
  type StakingSnapshotState,
} from "@/entities/validator";
import { DelegateView, toAddress } from "@/features/staking-delegate";
import {
  ValidatorView,
  useTrackedValidators,
} from "@/features/staking-validator";
import { useValidatorKey, ValidatorKeyCard } from "@/features/validator-keys";
import { formatGweiAsCmu } from "@/shared/lib";
import { isDelegationAvailable, useAppStore } from "@/shared/model";
import { DotPill, Notice, type DotPillTone } from "@/shared/ui";
import { ValidatorDeposit } from "@/widgets/validator-deposit";
import { KeyExit, WalletExit } from "@/widgets/validator-exit";
import { StakingEntry } from "./staking-entry.component";
import {
  StakingError,
  StakingLoading,
  StakingNodeOffline,
  StakingSyncing,
} from "./staking-states.component";

type Tab = "overview" | "delegate" | "validator";
const TABS: readonly Tab[] = ["overview", "delegate", "validator"];

type PageState = "loading" | "offline" | "error" | "syncing" | "ready";

/** @returns Which shared state the page shows; the node being down wins. */
export function pageStateOf(
  state: StakingSnapshotState,
  isNodeConnected: boolean,
): PageState {
  if (!isNodeConnected) return "offline";
  if (state.status === "loading") return "loading";
  if (state.status === "error") return "error";
  return state.snapshot.network.head.isSyncing ? "syncing" : "ready";
}

const PILL_TONES: Record<PageState, DotPillTone> = {
  loading: "neutral",
  offline: "danger",
  error: "danger",
  syncing: "info",
  ready: "success",
};

/**
 * Staking (App routes here only when isStakingAvailable()). Network and
 * validator data are real, read from the beacon gateways; pool data comes
 * from the mock pool service, so delegation shows only where
 * isDelegationAvailable() (doc 5, step 3).
 * @param props - The wallet accounts and the active one.
 * @returns The staking page.
 */
export function StakingPage({
  activeWalletAddress,
  accounts,
}: {
  activeWalletAddress: string | null;
  accounts: readonly DerivedAccount[];
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const indices = useTrackedValidators((s) => s.indices);
  const { result: ownKey, reload: reloadOwnKey } = useValidatorKey();
  const ownPubkey = ownKey?.ok ? (ownKey.value.key?.pubkey ?? null) : null;
  const { state, reload } = useStakingSnapshot(
    ownPubkey === null ? indices : [ownPubkey, ...indices],
  );
  const isNodeConnected = useAppStore((s) => s.isConnected);
  const [tab, setTab] = useState<Tab>("overview");
  const tabs = isDelegationAvailable()
    ? TABS
    : TABS.filter((id) => id !== "delegate");
  const openPools = isDelegationAvailable() ? () => setTab("delegate") : null;
  const account = toAddress(activeWalletAddress);
  const pageState = pageStateOf(state, isNodeConnected);
  const tabLabels: Record<Tab, string> = {
    overview: t("staking:tabs.overview"),
    delegate: t("staking:tabs.delegate"),
    validator: t("staking:tabs.validator"),
  };

  const body = ((): JSX.Element => {
    if (pageState === "offline") {
      const last =
        state.status === "ready"
          ? state.snapshot
          : state.status === "error"
            ? state.last
            : null;
      return (
        <StakingNodeOffline
          lastReadAt={last?.readAt ?? null}
          onRetry={reload}
        />
      );
    }
    if (state.status === "loading") return <StakingLoading />;
    if (state.status === "error")
      return <StakingError detail={state.detail} onRetry={reload} />;
    if (pageState === "syncing")
      return <StakingSyncing head={state.snapshot.network.head} />;
    if (tab === "delegate") {
      return account === null ? (
        <Notice tone="warning" title={t("staking:state.noAccount")} />
      ) : (
        <DelegateView account={account} />
      );
    }
    if (tab === "validator") {
      const { snapshot } = state;
      const activeAccount = accounts.find(
        ({ address }) => address === activeWalletAddress,
      );
      return (
        <div className="space-y-5">
          <ValidatorKeyCard
            onChanged={reloadOwnKey}
            deposit={
              <ValidatorDeposit
                account={activeAccount}
                ejectionCmu={formatGweiAsCmu(
                  BigInt(snapshot.network.spec.ejectionBalanceGwei),
                )}
              />
            }
            exit={(info, onChanged) => (
              <KeyExit info={info} staking={snapshot} onChanged={onChanged} />
            )}
          />
          <ValidatorView
            snapshot={snapshot}
            onReload={reload}
            onBrowsePools={openPools}
            ownPubkey={ownPubkey}
            walletExit={(validator) => (
              <WalletExit
                account={activeAccount}
                validator={validator}
                staking={snapshot}
              />
            )}
          />
        </div>
      );
    }
    return (
      <StakingEntry
        onDelegate={openPools}
        onValidator={() => setTab("validator")}
      />
    );
  })();

  return (
    <div className="h-full overflow-y-auto px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex items-center gap-4">
          <nav
            aria-label={t("staking:breadcrumb")}
            className="text-xs font-semibold tracking-[0.15em] uppercase text-slate-400"
          >
            {t("staking:workspace")} <span className="mx-1.5">/</span>
            <span className="normal-case tracking-normal text-sm text-slate-800 dark:text-gray-100">
              {t("staking:title")}
            </span>
          </nav>
          <DotPill
            className="ml-auto"
            tone={PILL_TONES[pageState]}
            label={t(`staking:state.pill.${pageState}`)}
          />
        </header>
        {pageState === "ready" && (
          <div
            role="tablist"
            className="flex gap-1 border-b border-slate-200 dark:border-gray-800"
          >
            {tabs.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-t ${tab === id ? "border-accent text-accent" : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-gray-100"}`}
              >
                {tabLabels[id]}
              </button>
            ))}
          </div>
        )}
        {body}
      </div>
    </div>
  );
}
