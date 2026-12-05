import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import type { ValidatorSnapshot } from "@/entities/validator";
import { Card, TbaChip } from "@/shared/ui";
import { formatGweiAsCmu, WEI_PER_GWEI, formatSignedCmu } from "@/shared/lib";

const PERCENT = 100;
/** Attestation rewards are tiny next to a 32 CMU stake. */
const EPOCH_REWARD_DECIMALS = 6;

interface ValidatorStatsProps {
  snapshot: ValidatorSnapshot;
  ejectionBalanceGwei: string;
}

/** @returns One stat tile. */
function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: JSX.Element | string;
  hint: string;
}): JSX.Element {
  return (
    <Card padding="sm">
      <p className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
        {label}
      </p>
      <p className="mt-2 text-xl font-bold text-slate-800 dark:text-gray-100 tabular-nums">
        {value}
      </p>
      <p className="mt-1 text-xs text-slate-500 dark:text-gray-400">{hint}</p>
    </Card>
  );
}

/**
 * Participation and missed duties over the epochs the node still serves,
 * the ejection limit from the chain spec, and rewards per epoch.
 * @param props - The snapshot and the chain's ejection balance.
 * @returns The stat tiles and the per-epoch list.
 */
export function ValidatorStats({
  snapshot,
  ejectionBalanceGwei,
}: ValidatorStatsProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const { epochs, missedCount } = snapshot.performance;
  const attested = epochs.length - missedCount;
  const participation =
    epochs.length === 0
      ? "--"
      : `${Math.round((attested / epochs.length) * PERCENT)}%`;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Stat
          label={t("staking:validator.participation")}
          value={participation}
          hint={t("staking:validator.lastEpochs", { count: epochs.length })}
        />
        <Stat
          label={t("staking:validator.missed")}
          value={String(missedCount)}
          hint={t("staking:validator.lastEpochs", { count: epochs.length })}
        />
        <Stat
          label={t("staking:validator.ejectionLimit")}
          value={`${formatGweiAsCmu(BigInt(ejectionBalanceGwei))} CMU`}
          hint={t("staking:validator.fromChainSpec")}
        />
        <Stat
          label={t("staking:validator.estRewards")}
          value={<TbaChip />}
          hint={t("staking:validator.estRewardsHint")}
        />
      </div>
      <Card padding="sm">
        <h3 className="text-sm font-bold text-slate-800 dark:text-gray-100 mb-3">
          {t("staking:validator.perEpoch")}
        </h3>
        {epochs.length === 0 ? (
          <p className="text-sm text-slate-500">
            {t("staking:validator.noEpochs")}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-gray-800 text-sm">
            {epochs.map((epoch) => (
              <li
                key={epoch.epoch}
                className="flex items-center justify-between py-2"
              >
                <span className="text-slate-600 dark:text-gray-300">
                  {t("staking:validator.epoch", { epoch: epoch.epoch })}
                </span>
                {epoch.isMissed && (
                  <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                    {t("staking:validator.missedOne")}
                  </span>
                )}
                <span
                  className={`tabular-nums font-semibold ${epoch.rewardGwei < 0n ? "text-red-600 dark:text-red-400" : ""}`}
                >
                  {formatSignedCmu(
                    epoch.rewardGwei * WEI_PER_GWEI,
                    EPOCH_REWARD_DECIMALS,
                  )}{" "}
                  CMU
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
