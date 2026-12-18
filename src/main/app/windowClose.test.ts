import { EventEmitter } from "node:events";
import type { App } from "electron";
import { expect, it, vi } from "vitest";
import { onEveryWindowClose } from "./windowClose";

it("runs for every window, also when closing only hides it to the tray", () => {
  const app = new EventEmitter();
  const listener = vi.fn();
  onEveryWindowClose(app as unknown as App, listener);

  const windows = [new EventEmitter(), new EventEmitter()];
  for (const window of windows) {
    app.emit("browser-window-created", {}, window);
    // The tray case prevents the default, so "closed" never follows.
    window.emit("close", { preventDefault: () => undefined });
  }

  expect(listener).toHaveBeenCalledTimes(windows.length);
});
