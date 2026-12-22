// @vitest-environment jsdom
import { act, StrictMode, type JSX } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ValidatorRunState } from "@bridge/validator-keys";
import { dispatchNotification } from "@/entities/notification";
import { getSetting, getShellCapabilities, setSetting } from "@/shared/api";
import { useValidatorSleepReport } from "../model/use-sleep-report";
import { AutoStartOffer } from "./auto-start-offer.component";
import { ValidatorUpdateNote } from "./update-note.component";

vi.mock("react-i18next", () => {
  const t = (key: string, options?: object): string =>
    options ? `${key} ${JSON.stringify(options)}` : key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  getShellCapabilities: vi.fn(),
  getSetting: vi.fn(),
  setSetting: vi.fn(),
}));
vi.mock("@/entities/notification", () => ({
  dispatchNotification: vi.fn(),
  useNotificationStore: {
    getState: () => ({ hydrate: async () => undefined }),
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const MINUTE_MS = 60_000;
const ACTION = "staking:online.autoStartAction";

function SleepReport(): null {
  useValidatorSleepReport();
  return null;
}

describe("keeping the validator online", () => {
  let host: HTMLDivElement;
  let root: Root;
  let state: ValidatorRunState | null;
  let unseenMs: number | null;
  let reportSleep: () => void;
  let isLoginItemOn: boolean;

  const text = (): string => host.textContent ?? "";
  const render = (element: JSX.Element): Promise<void> =>
    act(async () => root.render(<StrictMode>{element}</StrictMode>));
  const clickAction = (): Promise<void> =>
    act(async () => host.querySelector("button")?.click());

  beforeEach(() => {
    vi.clearAllMocks();
    state = ValidatorRunState.ACTIVE;
    unseenMs = null;
    isLoginItemOn = false;
    vi.mocked(getShellCapabilities).mockResolvedValue({
      isTraySupported: true,
      isLoginItemSupported: true,
    });
    vi.mocked(getSetting).mockImplementation(async () => isLoginItemOn);
    vi.mocked(setSetting).mockImplementation(async (_, value) => {
      isLoginItemOn = value === true;
    });
    window.api = {
      validatorKeys: {
        getRunState: async () => state,
        onRunState: () => () => undefined,
        takeSleepMs: async () => {
          const taken = unseenMs;
          unseenMs = null;
          return taken;
        },
        onSleepReport: (callback: () => void) => {
          reportSleep = callback;
          return () => undefined;
        },
      },
    } as unknown as typeof window.api;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it("offers start at login and goes away once it is on", async () => {
    await render(<AutoStartOffer />);
    expect(text()).toContain(ACTION);

    await clickAction();

    expect(setSetting).toHaveBeenCalledWith("general.launchAtLogin", true);
    expect(text()).toBe("");
  });

  it("says when start at login could not be turned on", async () => {
    vi.mocked(setSetting).mockRejectedValue(new Error("read-only"));
    await render(<AutoStartOffer />);

    await clickAction();

    expect(text()).toContain("staking:online.autoStartFailed");
    expect(text()).toContain(ACTION);
  });

  it("offers nothing when it is on already, or not supported", async () => {
    isLoginItemOn = true;
    await render(<AutoStartOffer />);
    expect(text()).toBe("");

    isLoginItemOn = false;
    vi.mocked(getShellCapabilities).mockResolvedValue({
      isTraySupported: true,
      isLoginItemSupported: false,
    });
    await render(<AutoStartOffer key="again" />);
    expect(text()).toBe("");
  });

  it.each([
    [ValidatorRunState.ACTIVE, "staking:online.updateNote"],
    [ValidatorRunState.DOPPELGANGER, "staking:online.updateNote"],
    [ValidatorRunState.HELD, ""],
    [null, ""],
  ])("tells the update's cost for %s: %s", async (runState, note) => {
    state = runState;
    await render(<ValidatorUpdateNote />);
    expect(text()).toBe(note);
  });

  it("reports a sleep in hours and minutes, once", async () => {
    await render(<SleepReport />);
    expect(dispatchNotification).not.toHaveBeenCalled();

    unseenMs = 200 * MINUTE_MS;
    await act(async () => reportSleep());

    expect(dispatchNotification).toHaveBeenCalledExactlyOnceWith(
      "info",
      "staking:online.sleptTitle",
      'staking:online.sleptHours {"hours":3,"minutes":20}',
    );
  });

  it("reports a sleep that ended before the window opened", async () => {
    unseenMs = 12 * MINUTE_MS;
    await render(<SleepReport />);

    expect(dispatchNotification).toHaveBeenCalledExactlyOnceWith(
      "info",
      "staking:online.sleptTitle",
      'staking:online.sleptMinutes {"minutes":12}',
    );
  });
});
