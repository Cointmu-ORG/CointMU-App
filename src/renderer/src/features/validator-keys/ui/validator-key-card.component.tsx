import { useState, type JSX, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  SlashingProtection,
  ValidatorKeyState,
  type ValidatorKeyInfo,
  type ValidatorKeySummary,
} from "@bridge/validator-keys";
import { Badge, Button, Card, Notice, type NoticeTone } from "@/shared/ui";
import { useValidatorKey } from "../model/use-validator-key";
import { AutoStartOffer } from "./auto-start-offer.component";
import { ValidatorBetaNotice } from "./beta-notice.component";
import { CreateKeyDialog } from "./create-key-dialog.component";
import { ExportSlashing } from "./export-slashing.component";
import { ImportKeyDialog } from "./import-key-dialog.component";
import { KeyError } from "./key-error.component";
import { MoveOutDialog } from "./move-out-dialog.component";

const STATE_TONES: Record<ValidatorKeyState, NoticeTone> = {
  [ValidatorKeyState.ACTIVE_HERE]: "info",
  [ValidatorKeyState.HELD]: "warning",
  [ValidatorKeyState.BLOCKED]: "danger",
  [ValidatorKeyState.MOVED_OUT]: "info",
  [ValidatorKeyState.EXITED]: "info",
};

/** Renders the key's exit; `onChanged` reads the key again. */
type ExitSlot = (key: ValidatorKeyInfo, onChanged: () => void) => ReactNode;

function KeyDetails({
  info,
  minutes,
  deposit,
  exit,
  onChanged,
}: {
  info: ValidatorKeyInfo;
  minutes: number;
  deposit: ReactNode;
  exit: ExitSlot | undefined;
  onChanged: () => void;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <>
      <p className="font-mono text-xs break-all text-slate-700 dark:text-gray-300">
        {info.pubkey}
      </p>
      <Notice
        tone={STATE_TONES[info.state]}
        title={t(`staking:keys.state.${info.state}`, { minutes })}
      >
        {t("staking:keys.onePlace")}
      </Notice>
      {(info.state === ValidatorKeyState.ACTIVE_HERE ||
        info.state === ValidatorKeyState.HELD) && <AutoStartOffer />}
      {info.state === ValidatorKeyState.ACTIVE_HERE && deposit}
      {info.slashingProtection !== SlashingProtection.CONFIRMED_NONE && (
        <ExportSlashing />
      )}
      {info.state !== ValidatorKeyState.EXITED && (
        <>
          <MoveOutAction onChanged={onChanged} />
          {exit?.(info, onChanged)}
        </>
      )}
    </>
  );
}

function MoveOutAction({ onChanged }: { onChanged: () => void }): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const [isOpen, setIsOpen] = useState(false);
  const close = (): void => {
    setIsOpen(false);
    onChanged();
  };
  return (
    <div className="space-y-2">
      <Button variant="secondary" size="sm" onClick={() => setIsOpen(true)}>
        {t("staking:moveOut.action")}
      </Button>
      <p className="text-xs text-slate-500 dark:text-gray-400">
        {t("staking:moveOut.hint")}
      </p>
      {isOpen && <MoveOutDialog onClose={close} />}
    </div>
  );
}

type Dialog = "none" | "create" | "import";

function KeyActions({
  summary,
  onChanged,
}: {
  summary: ValidatorKeySummary;
  onChanged: () => void;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const [dialog, setDialog] = useState<Dialog>("none");
  const close = (): void => {
    setDialog("none");
    onChanged();
  };
  return (
    <>
      <p className="text-sm text-slate-600 dark:text-gray-400">
        {t("staking:keys.intro")}
      </p>
      <ValidatorBetaNotice />
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => setDialog("create")}>
          {t("staking:keys.create")}
        </Button>
        <Button variant="secondary" onClick={() => setDialog("import")}>
          {t("staking:keys.import")}
        </Button>
      </div>
      {dialog === "create" && <CreateKeyDialog onClose={close} />}
      {dialog === "import" && (
        <ImportKeyDialog
          noSigningMinutes={summary.noSigningMinutes}
          onClose={close}
        />
      )}
    </>
  );
}

/**
 * This install's one validator key (N14): create or import it, or see its
 * state and export its slashing protection.
 * @param props.deposit - Shown for a key that runs here.
 * @param props.exit - Shown for a key whose validator has not left.
 * @param props.onChanged - The key was created, imported, moved or exited.
 * @returns The card; nothing while main answers.
 */
export function ValidatorKeyCard({
  deposit,
  exit,
  onChanged,
}: {
  deposit?: ReactNode;
  exit?: ExitSlot;
  onChanged?: () => void;
}): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  const { result, reload: reloadKey } = useValidatorKey();
  if (result === null) return null;

  const reload = (): void => {
    reloadKey();
    onChanged?.();
  };

  const body = ((): JSX.Element => {
    if (!result.ok) return <KeyError code={result.code} />;
    const { key, isSupported, noSigningMinutes } = result.value;
    if (key !== null)
      return (
        <KeyDetails
          info={key}
          minutes={noSigningMinutes}
          deposit={deposit}
          exit={exit}
          onChanged={reload}
        />
      );
    if (isSupported)
      return <KeyActions summary={result.value} onChanged={reload} />;
    return (
      <p className="text-sm text-slate-600 dark:text-gray-400">
        {t("staking:keys.unsupported")}
      </p>
    );
  })();

  return (
    <Card padding="sm" className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-bold text-slate-800 dark:text-gray-100">
          {t("staking:keys.title")}
        </h2>
        <Badge tone="warning">{t("staking:beta.badge")}</Badge>
      </div>
      {body}
    </Card>
  );
}
