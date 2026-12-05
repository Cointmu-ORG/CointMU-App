import { useId, useState, type FormEvent, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui";
import { useTrackedValidators } from "../model/tracked-validators.store";

/**
 * Adds a validator to follow by its index. Nothing is signed: the app only
 * reads the validator's public status.
 * @returns The form.
 */
export function TrackValidatorForm(): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const inputId = useId();
  const track = useTrackedValidators((s) => s.track);
  const [text, setText] = useState("");
  const [isInvalid, setIsInvalid] = useState(false);

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    if (track(text)) {
      setText("");
      setIsInvalid(false);
    } else {
      setIsInvalid(true);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
      <div>
        <label
          htmlFor={inputId}
          className="block text-xs font-bold text-slate-600 dark:text-gray-300 mb-1.5"
        >
          {t("staking:validator.trackLabel")}
        </label>
        <input
          id={inputId}
          inputMode="numeric"
          value={text}
          aria-invalid={isInvalid}
          placeholder="58"
          onChange={(event) => {
            setText(event.target.value);
            setIsInvalid(false);
          }}
          className="w-32 px-3 py-2 rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-950 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
      </div>
      <Button type="submit" variant="secondary">
        {t("staking:validator.track")}
      </Button>
      {isInvalid && (
        <p
          role="alert"
          className="w-full text-xs font-medium text-red-600 dark:text-red-400"
        >
          {t("staking:validator.trackInvalid")}
        </p>
      )}
    </form>
  );
}
