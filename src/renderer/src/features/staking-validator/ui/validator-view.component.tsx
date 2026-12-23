import { useState, type JSX, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import {
  exitTimesOf,
  type StakingSnapshot,
  type ValidatorSnapshot,
} from "@/entities/validator";
import { Button, Card, Notice } from "@/shared/ui";
import { useTrackedValidators } from "../model/tracked-validators.store";
import { DuplicateKeyDialog } from "./duplicate-key-dialog.component";
import { NetworkStatus } from "./network-status.component";
import { SwitchToDelegationDialog } from "./switch-to-delegation-dialog.component";
import { TrackValidatorForm } from "./track-validator-form.component";
import { ValidatorHero } from "./validator-hero.component";
import { ValidatorStats } from "./validator-stats.component";
import { ValidatorWarnings } from "./validator-warnings.component";

interface ValidatorViewProps {
  snapshot: StakingSnapshot;
  onReload: () => void;
  /** null until pools exist: no switch to delegation is offered. */
  onBrowsePools: (() => void) | null;
  /** This install's validator key; its validator needs no following. */
  ownPubkey?: string | null;
  /** The wallet's way to exit the shown validator. */
  walletExit?: (validator: ValidatorSnapshot) => ReactNode;
}

type Dialog = "none" | "duplicate" | "switch";

/**
 * Validator tab: network state and the followed validators' status,
 * warnings and rewards, with this install's own validator first.
 * @param props - The beacon snapshot, reload, the way to the pool list, this
 *   install's key and the wallet exit.
 * @returns The validator screen.
 */
export function ValidatorView({
  snapshot,
  onReload,
  onBrowsePools,
  ownPubkey = null,
  walletExit,
}: ValidatorViewProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const { indices, untrack } = useTrackedValidators();
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>("none");
  const { network, validators } = snapshot;
  const own = validators.find((v) => v.view.pubkey === ownPubkey);
  const current =
    validators.find((v) => v.view.index === selected) ?? own ?? validators[0];
  const shown =
    own === undefined || indices.includes(own.view.index)
      ? indices
      : [own.view.index, ...indices];
  const unknown = indices.filter(
    (i) => !validators.some((v) => v.view.index === i),
  );

  return (
    <div className="space-y-5">
      <NetworkStatus network={network} />
      <Card padding="sm" className="space-y-4">
        {shown.length > 0 && (
          <div
            className="flex flex-wrap gap-2"
            role="tablist"
            aria-label={t("staking:validator.tracked")}
          >
            {shown.map((index) => (
              <span
                key={index}
                className={`inline-flex items-center rounded-full border text-xs font-semibold ${current?.view.index === index ? "border-accent text-accent" : "border-slate-200 dark:border-gray-700"}`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={current?.view.index === index}
                  onClick={() => setSelected(index)}
                  className={`pl-3 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${indices.includes(index) ? "pr-1 rounded-l-full" : "pr-3 rounded-full"}`}
                >
                  #{index}
                </button>
                {indices.includes(index) && (
                  <button
                    type="button"
                    onClick={() => untrack(index)}
                    aria-label={t("staking:validator.untrack", { index })}
                    className="pr-2 pl-1 py-1 rounded-r-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        <TrackValidatorForm />
        {unknown.length > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            {t("staking:validator.unknown", { indices: unknown.join(", ") })}
          </p>
        )}
      </Card>
      {current === undefined ? (
        <Notice tone="info" title={t("staking:validator.emptyTitle")}>
          {t("staking:validator.emptyBody")}
        </Notice>
      ) : (
        <>
          <ValidatorHero
            snapshot={current}
            isOwn={current === own}
            times={exitTimesOf(current, network, snapshot.readAt)}
          />
          <ValidatorWarnings
            snapshot={current}
            ejectionBalanceGwei={network.spec.ejectionBalanceGwei}
            onSwitchToDelegation={
              onBrowsePools === null ? null : () => setDialog("switch")
            }
          />
          <ValidatorStats
            snapshot={current}
            ejectionBalanceGwei={network.spec.ejectionBalanceGwei}
          />
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setDialog("duplicate")}>
              {t("staking:validator.checkDuplicate")}
            </Button>
            {onBrowsePools !== null && (
              <Button variant="secondary" onClick={() => setDialog("switch")}>
                {t("staking:validator.switch")}
              </Button>
            )}
          </div>
          {walletExit?.(current)}
          <p className="text-xs text-slate-500 dark:text-gray-400">
            {t("staking:validator.outOfScope")}
          </p>
        </>
      )}
      {dialog === "duplicate" && current !== undefined && (
        <DuplicateKeyDialog
          liveness={current.view.liveness}
          epoch={network.currentEpoch - 1}
          onClose={() => setDialog("none")}
          onCheckAgain={() => {
            setDialog("none");
            onReload();
          }}
        />
      )}
      {dialog === "switch" && onBrowsePools !== null && (
        <SwitchToDelegationDialog
          onClose={() => setDialog("none")}
          onBrowsePools={() => {
            setDialog("none");
            onBrowsePools();
          }}
        />
      )}
    </div>
  );
}
