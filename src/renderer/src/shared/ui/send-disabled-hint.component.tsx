import { type JSX } from "react";
import { useTranslation } from "react-i18next";

export interface SendDisabledHintProps {
  /** Referenced by the disabled Send button's aria-describedby. */
  readonly id?: string;
  readonly className?: string;
}

/**
 * Says why sending is off in the read-only 1.11 app.
 * @param props - The element id and classes.
 * @returns The notice paragraph.
 */
export function SendDisabledHint({
  id,
  className,
}: SendDisabledHintProps): JSX.Element {
  const { t } = useTranslation("common");
  return (
    <p id={id} className={className}>
      {t("common:readOnly.sendDisabled")}
    </p>
  );
}
