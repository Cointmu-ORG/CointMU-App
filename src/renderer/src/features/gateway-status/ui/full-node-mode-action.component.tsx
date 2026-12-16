import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { NodeMode } from "@bridge/types";
import { setNodeMode } from "@/shared/api";
import { refusalMessageOf, type RefusalMessage } from "@/shared/model";
import { ACTION_BUTTON } from "./banner-styles";

const SWITCH_FAILED: RefusalMessage = {
  key: "settings:networkSettings.nodeMode.switchFailed",
  values: {},
};

/**
 * The unreachable banner's "Full node mode" button (Task C4): runs the
 * light → full switch and says why main refused it, e.g. off campus on an
 * empty database (Task B3).
 * @returns The button, and the refusal once there is one.
 */
export function FullNodeModeAction(): JSX.Element {
  const { t, i18n } = useTranslation(["node", "settings"]);
  const [isSwitching, setIsSwitching] = useState(false);
  const [refusal, setRefusal] = useState<RefusalMessage | null>(null);

  const switchToFull = async (): Promise<void> => {
    setIsSwitching(true);
    setRefusal(null);
    try {
      const result = await setNodeMode({ mode: NodeMode.FULL });
      if (!result.ok) setRefusal(refusalMessageOf(result, i18n.language));
    } catch (err) {
      console.error("[gateway] Switch to full node mode failed", err);
      setRefusal(SWITCH_FAILED);
    } finally {
      setIsSwitching(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void switchToFull()}
        disabled={isSwitching}
        className={ACTION_BUTTON}
      >
        {t("node:gateway.fullNodeMode")}
      </button>
      {refusal && (
        <p role="status" className="basis-full">
          {t(refusal.key, refusal.values)}
        </p>
      )}
    </>
  );
}
