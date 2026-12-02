import { describe, expect, it } from "vitest";
import type { Announcement, AnnouncementType } from "@bridge/types";
import { orderAnnouncements } from "./announcement-order";

const announcement = (id: string, type: AnnouncementType): Announcement => ({
  id,
  type,
  title: id,
  message: "",
  link: null,
  isDismissible: type !== "warning",
});

describe("orderAnnouncements", () => {
  it("puts warnings first, then maintenance, update, info, keeping feed order within a type", () => {
    const feed = [
      announcement("i1", "info"),
      announcement("u1", "update"),
      announcement("w1", "warning"),
      announcement("m1", "maintenance"),
      announcement("i2", "info"),
      announcement("w2", "warning"),
    ];

    expect(orderAnnouncements(feed).map((a) => a.id)).toEqual([
      "w1",
      "w2",
      "m1",
      "u1",
      "i1",
      "i2",
    ]);
  });

  it("does not reorder its input", () => {
    const feed = [announcement("i1", "info"), announcement("w1", "warning")];

    orderAnnouncements(feed);

    expect(feed.map((a) => a.id)).toEqual(["i1", "w1"]);
  });
});
