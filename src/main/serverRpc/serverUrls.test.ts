import { describe, expect, it } from "vitest";
import { parseServerUrls, ServerUrlsError } from "./serverUrls";

describe("parseServerUrls", () => {
  it("reads a comma-separated list in order, trimmed", () => {
    expect(
      parseServerUrls(
        "http://rpc-a.test.invalid:8585, https://rpc-b.test.invalid",
      ),
    ).toEqual(["http://rpc-a.test.invalid:8585", "https://rpc-b.test.invalid"]);
  });

  it("gives an empty list when the build sets nothing", () => {
    expect(parseServerUrls(undefined)).toEqual([]);
    expect(parseServerUrls("")).toEqual([]);
    expect(parseServerUrls(" , ")).toEqual([]);
  });

  it("refuses an entry that is not an http(s) URL, naming it", () => {
    expect(() => parseServerUrls("ftp://rpc-a.test.invalid")).toThrow(
      ServerUrlsError,
    );
    expect(() =>
      parseServerUrls("http://rpc-a.test.invalid:8585,not a url"),
    ).toThrow(/not a url/);
  });
});
