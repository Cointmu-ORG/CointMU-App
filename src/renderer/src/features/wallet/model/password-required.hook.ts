import { useEffect, useState } from "react";
import { getSetting } from "@/shared/api";

/** Settings → Security; on (the default) until the stored value says off. */
export function usePasswordRequired(): boolean {
  const [isPasswordRequired, setIsPasswordRequired] = useState(true);
  useEffect(() => {
    let isMounted = true;
    getSetting<boolean | undefined>("security.confirmPasswordOnSend")
      .then((stored) => {
        if (isMounted) setIsPasswordRequired(stored !== false);
      })
      .catch((err: unknown) => {
        console.error("Failed to read the send password setting", err);
      });
    return () => {
      isMounted = false;
    };
  }, []);
  return isPasswordRequired;
}
