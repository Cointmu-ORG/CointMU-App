// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_POS_SCHEDULE, type PosSchedule } from "@bridge/pos-schedule";
import { usePosSchedule } from "./pos-schedule.hook";

const OVERRIDE: PosSchedule = { noticeStartMs: 1, switchAtMs: null };
const LATER: PosSchedule = { noticeStartMs: 1, switchAtMs: 2 };

const ipc = vi.hoisted(() => ({
  resolveGet: (_schedule: PosSchedule): void => undefined,
  emit: (_schedule: PosSchedule): void => undefined,
}));
vi.mock("../api/pos-schedule.service", () => ({
  getPosSchedule: () =>
    new Promise<PosSchedule>((resolve) => {
      ipc.resolveGet = resolve;
    }),
  subscribePosSchedule: (callback: (schedule: PosSchedule) => void) => {
    ipc.emit = callback;
    return () => undefined;
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function renderHook(): { current: PosSchedule | null } {
  const seen: { current: PosSchedule | null } = { current: null };
  function Probe(): null {
    seen.current = usePosSchedule();
    return null;
  }
  act(() => createRoot(document.createElement("div")).render(<Probe />));
  return seen;
}

describe("usePosSchedule", () => {
  it("uses the build's schedule until main answers, then main's", async () => {
    const seen = renderHook();
    expect(seen.current).toEqual(DEFAULT_POS_SCHEDULE);

    await act(async () => ipc.resolveGet(OVERRIDE));

    expect(seen.current).toEqual(OVERRIDE);
  });

  it("follows a change event, and ignores a get answer older than it", async () => {
    const seen = renderHook();

    act(() => ipc.emit(LATER));
    await act(async () => ipc.resolveGet(OVERRIDE));

    expect(seen.current).toEqual(LATER);
  });
});
