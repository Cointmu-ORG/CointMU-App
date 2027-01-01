import { useEffect, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  NodeMode,
  SwitchRefusal,
  type FullModeAvailability,
} from "@bridge/types";
import { getFullModeAvailability, setNodeMode } from "@/shared/api";
import {
  refusalMessageOf,
  useIsFullNodeMode,
  type RefusalMessage,
} from "@/shared/model";
import { DIALOG_BUTTON_CLASS, SettingsDialog } from "@/shared/ui";
import {
  FullNodeProgressBlock,
  useFullNodeProgress,
} from "./full-node-progress.component";
import {
  SettingChoice,
  SettingRow,
  SettingsGroup,
} from "./setting-controls.component";

type Availability =
  | { readonly kind: "loading" }
  | { readonly kind: "failed" }
  | { readonly kind: "ready"; readonly value: FullModeAvailability };

const message = (key: string): RefusalMessage => ({ key, values: {} });

/** @returns Why Full is off now, or null when it may be chosen. */
function fullOffReason(
  availability: Availability,
  language: string,
): RefusalMessage | null {
  if (availability.kind === "loading") {
    return message("settings:networkSettings.nodeMode.checking");
  }
  if (availability.kind === "failed") {
    return message("settings:networkSettings.nodeMode.checkFailed");
  }
  const { resources, refusal } = availability.value;
  // R18: one shortfall at a time, disk first.
  const shortfall = resources.shortfall[0];
  if (shortfall !== undefined) {
    return message(`settings:networkSettings.nodeMode.${shortfall}`);
  }
  return refusal === null ? null : refusalMessageOf(refusal, language);
}

/** Reads main's availability check once per mount (Task C3). */
function useAvailability(): Availability {
  const [availability, setAvailability] = useState<Availability>({
    kind: "loading",
  });
  useEffect(() => {
    let isMounted = true;
    getFullModeAvailability()
      .then((value) => {
        if (isMounted) setAvailability({ kind: "ready", value });
      })
      .catch((err: unknown) => {
        console.error("[node-mode] Availability check failed", err);
        if (isMounted) setAvailability({ kind: "failed" });
      });
    return () => {
      isMounted = false;
    };
  }, []);
  return availability;
}

type SwitchRequest = { mode: NodeMode; isConfirmed?: boolean };

interface ModeSwitch {
  readonly note: RefusalMessage | null;
  readonly isBusy: boolean;
  readonly isConfirming: boolean;
  readonly request: (request: SwitchRequest) => Promise<void>;
  readonly cancelConfirmation: () => void;
}

const STARTING_KEY = "settings:networkSettings.nodeMode.starting";

/** Sends switch requests to main and keeps what the row says about them. */
function useModeSwitch(
  language: string,
  isFull: boolean,
  hasProgress: boolean,
): ModeSwitch {
  const [note, setNote] = useState<RefusalMessage | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [wasFull, setWasFull] = useState(isFull);

  // A start that fails after the switch was accepted runs light mode again
  // (R19) and the banner tells why, so "starting" goes when full mode ends.
  // Adjusted while rendering, as React advises for state that follows a prop.
  if (isFull !== wasFull) {
    setWasFull(isFull);
    if (!isFull && note?.key === STARTING_KEY) setNote(null);
  }
  // The progress says more, and "starting" must not return when it ends.
  if (hasProgress && note?.key === STARTING_KEY) setNote(null);

  const request = async (switchRequest: SwitchRequest): Promise<void> => {
    setIsBusy(true);
    setNote(null);
    try {
      const result = await setNodeMode(switchRequest);
      setIsConfirming(
        !result.ok && result.reason === SwitchRefusal.NEEDS_CONFIRMATION,
      );
      if (result.ok) {
        if (switchRequest.mode === NodeMode.FULL) {
          setNote(message(STARTING_KEY));
        }
        return;
      }
      setNote(refusalMessageOf(result, language));
    } catch (err) {
      console.error("[node-mode] Switch failed", err);
      setNote(message("settings:networkSettings.nodeMode.switchFailed"));
    } finally {
      setIsBusy(false);
    }
  };
  return {
    note,
    isBusy,
    isConfirming,
    request,
    cancelConfirmation: () => setIsConfirming(false),
  };
}

/** The full → light question while a validator runs (doc 3.3 wording). */
function LeaveFullDialog({
  isBusy,
  onCancel,
  onConfirm,
}: {
  readonly isBusy: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <SettingsDialog
      title={t("settings:networkSettings.nodeMode.confirmTitle")}
      onClose={onCancel}
      actions={
        <>
          <button className={DIALOG_BUTTON_CLASS.secondary} onClick={onCancel}>
            {t("settings:general.cancel")}
          </button>
          <button
            className={DIALOG_BUTTON_CLASS.danger}
            disabled={isBusy}
            onClick={onConfirm}
          >
            {t("settings:networkSettings.nodeMode.confirm")}
          </button>
        </>
      }
    >
      <p>{t("settings:networkSettings.nodeMode.confirmBody")}</p>
    </SettingsDialog>
  );
}

/**
 * Settings → Network → Node mode: Light (default) or Full node, switched
 * while the app runs. Full is disabled with the reason main gives; leaving
 * full with a running validator asks first. In full mode the node's progress
 * shows below (#260).
 * @returns The setting and its confirmation.
 */
export function NodeModeSetting(): JSX.Element {
  const { t, i18n } = useTranslation();
  const isFull = useIsFullNodeMode();
  const availability = useAvailability();
  const progress = useFullNodeProgress(isFull);
  const modeSwitch = useModeSwitch(i18n.language, isFull, progress !== null);
  const current = isFull ? NodeMode.FULL : NodeMode.LIGHT;
  const offReason = isFull ? null : fullOffReason(availability, i18n.language);
  const shown = offReason ?? modeSwitch.note;
  const title = t("settings:networkSettings.nodeMode.title");

  return (
    <SettingsGroup title={t("settings:networkSettings.nodeMode.section")}>
      <SettingRow
        title={title}
        description={
          <>
            {t("settings:networkSettings.nodeMode.desc")}
            {shown && (
              <span role="status" className="block mt-1">
                {t(shown.key, shown.values)}
              </span>
            )}
          </>
        }
      >
        <SettingChoice<NodeMode>
          label={title}
          value={current}
          options={[
            {
              value: NodeMode.LIGHT,
              label: t("settings:networkSettings.nodeMode.light"),
              isDisabled: modeSwitch.isBusy,
            },
            {
              value: NodeMode.FULL,
              label: t("settings:networkSettings.nodeMode.full"),
              isDisabled: modeSwitch.isBusy || offReason !== null,
            },
          ]}
          onChange={(mode) => {
            if (mode !== current) void modeSwitch.request({ mode });
          }}
        />
      </SettingRow>
      {progress !== null && <FullNodeProgressBlock progress={progress} />}
      {modeSwitch.isConfirming && (
        <LeaveFullDialog
          isBusy={modeSwitch.isBusy}
          onCancel={modeSwitch.cancelConfirmation}
          onConfirm={() =>
            void modeSwitch.request({ mode: NodeMode.LIGHT, isConfirmed: true })
          }
        />
      )}
    </SettingsGroup>
  );
}
