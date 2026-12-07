import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { useStoredSetting } from "@/features/settings";
import {
  SettingRow,
  SettingSwitch,
  SettingsGroup,
} from "./setting-controls.component";

// Moved from 1.x's mining.lowPriority by the store migration (design 1.5).
const LOW_PRIORITY_KEY = "node.lowPriority";

/**
 * Settings → Network → Resource use: geth's CPU priority, applied to the
 * running node without a restart.
 * @returns The section.
 */
export function NodePrioritySetting(): JSX.Element {
  const { t } = useTranslation();
  const [isLowPriority, setIsLowPriority] = useStoredSetting(
    LOW_PRIORITY_KEY,
    false,
  );
  const title = t("settings:networkSettings.lowPriorityTitle");
  return (
    <SettingsGroup title={t("settings:networkSettings.resourceUse")}>
      <SettingRow
        title={title}
        description={t("settings:networkSettings.lowPriorityDesc")}
      >
        <SettingSwitch
          label={title}
          checked={isLowPriority}
          onChange={setIsLowPriority}
        />
      </SettingRow>
    </SettingsGroup>
  );
}
