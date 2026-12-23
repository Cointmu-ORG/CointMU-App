import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  ValidatorStatusPill,
  isValidatorOffline,
  type ExitTimes,
  type ValidatorSnapshot,
} from "@/entities/validator";
import { formatDateTime, formatGweiAsCmu } from "@/shared/lib";
import { DotPill } from "@/shared/ui";

const PUBKEY_HEAD = 10;
const PUBKEY_TAIL = 6;

const shortKey = (pubkey: string): string =>
  `${pubkey.slice(0, PUBKEY_HEAD)}…${pubkey.slice(-PUBKEY_TAIL)}`;

interface ExitDate {
  readonly label: string;
  readonly atMs: number;
}

interface ValidatorHeroProps {
  snapshot: ValidatorSnapshot;
  isOwn?: boolean;
  times?: ExitTimes | null;
}

/**
 * Validator hero: status, balance and key. Offline (isValidatorOffline) turns
 * it into the "Offline" variant from Penpot, in the warning tone, with the
 * epochs missed so far.
 * @param props - The validator snapshot, whether its key is this install's,
 *   and its exit times.
 * @returns The hero card.
 */
export function ValidatorHero({
  snapshot,
  isOwn = false,
  times = null,
}: ValidatorHeroProps): JSX.Element {
  const { t, i18n } = useTranslation(["staking"]);
  const { view, performance } = snapshot;
  const isOffline = isValidatorOffline(view, performance);
  const exitDates = [
    { label: t("staking:validator.exitAt"), atMs: times?.exitMs ?? null },
    {
      label: t("staking:validator.withdrawableAt"),
      atMs: times?.withdrawableMs ?? null,
    },
  ].filter((date): date is ExitDate => date.atMs !== null);
  return (
    <section
      className={`rounded-2xl p-7 text-white ${isOffline ? "bg-gradient-to-br from-amber-950 to-slate-950" : "bg-gradient-to-br from-slate-800 to-slate-950"}`}
    >
      <div className="flex items-center gap-3">
        <ValidatorStatusPill state={view.state} isOffline={isOffline} />
        {isOwn && (
          <DotPill tone="info" label={t("staking:validator.yours")} size="sm" />
        )}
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
        {exitDates.map(({ label, atMs }) => (
          <div key={label}>
            <dt className="text-[10px] font-semibold tracking-wider uppercase text-white/50">
              {label}
            </dt>
            <dd className="mt-1 font-semibold">
              {formatDateTime(atMs, i18n.language)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
