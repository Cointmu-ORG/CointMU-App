// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UpdateNoticeKind, type UpdateNotice } from "@bridge/update-notice";

vi.mock("react-i18next", () => {
  const t = (key: string): string => key;
  const i18n = { language: "en" };
  return { useTranslation: () => ({ t, i18n }) };
});
const dispatchNotification = vi.hoisted(() => vi.fn());
vi.mock("@/entities/notification", () => ({
  dispatchNotification,
  useNotificationStore: {
    getState: () => ({ hydrate: async () => undefined }),
  },
}));

import { useUpdateNoticeNotification } from "../model/use-update-notice-notification";
import { UpdateNoticeBanner } from "./update-notice-banner.component";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const DAY_MS = 86_400_000;
const FORK: UpdateNotice = {
  kind: UpdateNoticeKind.FORK,
  fork: { name: "HEZE", epoch: 10, atMs: Date.now() + 3 * DAY_MS },
};
const MANDATORY: UpdateNotice = {
  kind: UpdateNoticeKind.MANDATORY,
  minAppVersion: "2.1.0",
  deadlineMs: Date.now() + DAY_MS,
};

const listeners = new Set<(notices: readonly UpdateNotice[]) => void>();
const openReleasePage = vi.fn(async () => undefined);
let listed: readonly UpdateNotice[] = [];
let root: Root;
let container: HTMLElement;

function Harness(): React.JSX.Element {
  useUpdateNoticeNotification();
  return <UpdateNoticeBanner />;
}

async function render(notices: readonly UpdateNotice[]): Promise<void> {
  listed = notices;
  await act(async () => root.render(<Harness />));
}

async function push(notices: readonly UpdateNotice[]): Promise<void> {
  await act(async () => listeners.forEach((listener) => listener(notices)));
}

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  Object.assign(window, {
    api: {
      updateNotice: {
        list: async () => listed,
        onChanged: (listener: (notices: readonly UpdateNotice[]) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        openReleasePage,
      },
    },
  });
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => act(async () => root.unmount()));

describe("UpdateNoticeBanner", () => {
  it("shows nothing without a notice", async () => {
    await render([]);

    expect(container.innerHTML).toBe("");
    expect(dispatchNotification).not.toHaveBeenCalled();
  });

  it("shows each notice with one button only, which opens the release page", async () => {
    await render([FORK, MANDATORY]);

    const alerts = [...container.querySelectorAll('[role="alert"]')];
    expect(alerts.map((a) => a.querySelector("p")?.textContent)).toEqual([
      "node:updateNotice.fork",
      "node:updateNotice.mandatory",
    ]);
    const buttons = alerts[0].querySelectorAll("button");
    expect(buttons).toHaveLength(1);

    await act(async () => buttons[0].click());
    expect(openReleasePage).toHaveBeenCalledOnce();
  });

  it("follows main and notifies once per notice", async () => {
    await render([]);

    await push([FORK]);
    await push([FORK, MANDATORY]);
    await push([FORK]);

    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(dispatchNotification.mock.calls.map((call) => call[2])).toEqual([
      "node:updateNotice.fork",
      "node:updateNotice.mandatory",
    ]);
  });
});
