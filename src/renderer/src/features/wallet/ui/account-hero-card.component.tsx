import { type DerivedAccount, AccountIcon } from "@/entities/account";
import { type JSX } from "react";
import { useTranslation } from "react-i18next";
import { QRCodeSVG } from "qrcode.react";
import { ArrowUp, ArrowDown, Check, Copy } from "lucide-react";
import { PrivateAmount } from "@/shared/ui";
import { useBalanceFreshness, useWriteBlockReason } from "@/shared/model";
import { AccountLabelEditor } from "./account-label-editor.component";

interface AccountHeroCardProps {
  activeAccount: DerivedAccount | undefined;
  balance: string;
  copied: boolean;
  onReceive: () => void;
  onSend: () => void;
  onCopy: () => void;
  onRename: (address: string, label: string) => Promise<void>;
}

/**
 * Hero card for the selected account showing its identity, QR code, node-reported
 * balance, and the primary send, receive, and copy actions.
 * @param props - The active account, gradient, balance, copy flag, and handlers.
 * @returns The rendered account hero card.
 */
function AccountHeroCard({
  activeAccount,
  balance,
  copied,
  onReceive,
  onSend,
  onCopy,
  onRename,
}: AccountHeroCardProps): JSX.Element {
  const { t } = useTranslation();
  const writeBlock = useWriteBlockReason();
  const freshness = useBalanceFreshness();

  return (
    <div className="rounded-2xl bg-gradient-to-br from-slate-800 via-slate-850 to-slate-950 p-7 text-white relative overflow-hidden">
      <div className="absolute -right-8 -top-8 w-48 h-48 rounded-full bg-white/3 blur-sm" />

      <div className="relative z-10">
        <div className="flex items-start justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="flex-shrink-0 rounded-full overflow-hidden w-16 h-16">
              <AccountIcon address={activeAccount?.address || ""} size={64} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                {activeAccount && (
                  <AccountLabelEditor
                    key={activeAccount.address}
                    label={activeAccount.label}
                    onRename={(label) => onRename(activeAccount.address, label)}
                  />
                )}
                <span className="text-[9px] font-semibold tracking-wider uppercase text-white/50 bg-white/10 px-1.5 py-0.5 rounded">
                  EOA
                </span>
              </div>
              <p className="text-xs text-white/50 font-mono mt-0.5">
                {activeAccount?.address}
              </p>
            </div>
          </div>

          <div
            className="w-20 h-20 rounded-lg bg-white p-1.5 cursor-pointer hover:opacity-90 transition-opacity"
            onClick={onReceive}
          >
            {activeAccount?.address ? (
              <QRCodeSVG
                value={activeAccount.address}
                className="w-full h-full"
              />
            ) : (
              <div className="w-full h-full bg-[repeating-conic-gradient(#000_0%_25%,#fff_0%_50%)] bg-[length:6px_6px] rounded-sm" />
            )}
          </div>
        </div>

        <div className={freshness.isStale ? "mb-5 opacity-50" : "mb-5"}>
          <div className="flex items-baseline gap-2.5">
            <span className="text-4xl font-bold tracking-tight">
              <PrivateAmount>{balance}</PrivateAmount>
            </span>
            <span className="text-lg font-semibold text-white/60">CMU</span>
          </div>
          <p className="text-sm text-white/40 mt-1">
            {freshness.caption ?? t("wallet:balanceFromNode")}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={onSend}
            disabled={writeBlock !== null}
            className="flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-accent/20 backdrop-blur-sm text-xs font-semibold text-accent hover:bg-accent hover:text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-accent/20 disabled:hover:text-accent"
          >
            <ArrowUp width={12} height={12} strokeWidth={2.5} />
            {writeBlock ?? t("wallet:send")}
          </button>
          <button
            onClick={onReceive}
            className="flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-accent/20 backdrop-blur-sm text-xs font-semibold text-accent hover:bg-accent hover:text-white transition-colors"
          >
            <ArrowDown width={12} height={12} strokeWidth={2.5} />
            {t("wallet:receive")}
          </button>
          <button
            onClick={onCopy}
            className="flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-accent/20 backdrop-blur-sm text-xs font-semibold text-accent hover:bg-accent hover:text-white transition-colors"
          >
            {copied ? (
              <Check width={12} height={12} />
            ) : (
              <Copy width={12} height={12} />
            )}
            {copied ? t("wallet:copied") : t("wallet:copyAddress")}
          </button>
        </div>
      </div>
    </div>
  );
}

export { AccountHeroCard };
export type { AccountHeroCardProps };
