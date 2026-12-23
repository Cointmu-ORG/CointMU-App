import { useEffect, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { getSetting, getShellCapabilities, setSetting } from "@/shared/api";
import { Button, Notice } from "@/shared/ui";

const LAUNCH_AT_LOGIN_KEY = "general.launchAtLogin";

/**
 * Offers to start the app at login, so a restarted computer brings the
 * validator back (phase 15 O8).
 * @returns The offer; nothing when it is on already or not supported here.
 */
export function AutoStartOffer(): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  const [isOffered, setIsOffered] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      getShellCapabilities(),
      getSetting<boolean | undefined>(LAUNCH_AT_LOGIN_KEY),
    ])
      .then(([capabilities, isOn]) => {
        if (isMounted) setIsOffered(capabilities.isLoginItemSupported && !isOn);
      })
      .catch((err: unknown) => {
        console.error("Failed to read start at login", err);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  if (!isOffered) return null;

  const turnOn = async (): Promise<void> => {
    setIsBusy(true);
    try {
      await setSetting(LAUNCH_AT_LOGIN_KEY, true);
      setIsOffered(false);
    } catch (err) {
      console.error("Failed to turn on start at login", err);
      setHasFailed(true);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Notice tone="info" title={t("staking:online.autoStartTitle")}>
      <p>{t("staking:online.autoStartBody")}</p>
      {hasFailed && (
        <p role="alert" className="mt-2 font-medium">
          {t("staking:online.autoStartFailed")}
        </p>
      )}
      <Button
        variant="secondary"
        size="sm"
        className="mt-3"
        disabled={isBusy}
        onClick={() => void turnOn()}
      >
        {t("staking:online.autoStartAction")}
      </Button>
    </Notice>
  );
}
