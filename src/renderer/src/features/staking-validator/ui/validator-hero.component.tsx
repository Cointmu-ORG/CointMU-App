import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  ValidatorStatusPill,
  isValidatorOffline,
  type ValidatorSnapshot,
} from "@/entities/validator";
import { formatGweiAsCmu } from "@/shared/lib";

const PUBKEY_HEAD = 10;
const PUBKEY_TAIL = 6;

const shortKey = (pubkey: string): string =>
  `${pubkey.slice(0, PUBKEY_HEAD)}…${pubkey.slice(-PUBKEY_TAIL)}`;

/**
 * Validator hero: status, balance and key. Offline (isValidatorOffline) turns
 * it into the "Offline" variant from Penpot, in the warning tone, with the
 * epochs missed so far.
 * @param props - The validator snapshot.
 * @returns The hero card.
 */
export function ValidatorHero({
  snapshot,
}: {
  snapshot: ValidatorSnapshot;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const { view, performance } = snapshot;
  const isOffline = isValidatorOffline(view, performance);
  return (
    <section
      className={`rounded-2xl p-7 text-white ${isOffline ? "bg-gradient-to-br from-amber-950 to-slate-950" : "bg-gradient-to-br from-slate-800 to-slate-950"}`}
    >
      <div className="flex items-center gap-3">
        <ValidatorStatusPill state={view.state} isOffline={isOffline} />
        {isOffline && performance.missedCount > 0 && (
          <span className="text-[10px] font-bold tracking-wider uppercase text-amber-300">
            {t("staking:validator.offlineFor", {
              count: performance.missedCount,
            })}
          </span>
        )}
      </div>
      <p className="mt-4 text-[10px] font-semibold tracking-wider uppercase text-white/50">
        {t("staking:validator.balance")}
      </p>
      <p className="mt-1 text-4xl font-bold tabular-nums">
        {formatGweiAsCmu(view.balanceGwei)}
        <span className="ml-2 text-base font-semibold text-white/60">CMU</span>
      </p>
      <dl className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
        <div>
          <dt className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
            {t("staking:validator.index")}
          </dt>
          <dd className="mt-1 font-semibold">#{view.index}</dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
            {t("staking:validator.effectiveBalance")}
          </dt>
          <dd className="mt-1 font-semibold tabular-nums">
            {formatGweiAsCmu(view.effectiveBalanceGwei)} CMU
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
            {t("staking:validator.credentials")}
          </dt>
          <dd className="mt-1 font-semibold">{view.credentialType}</dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
            {t("staking:validator.key")}
          </dt>
          <dd className="mt-1 font-mono text-xs" title={view.pubkey}>
            {shortKey(view.pubkey)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
