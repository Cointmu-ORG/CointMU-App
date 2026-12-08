import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseNimbusSha512, urgencyLine } from "./releaseNotes.js";

const FIXTURES = join(__dirname, "fixtures");
const NIMBUS_NOTES = readFileSync(
  join(FIXTURES, "nimbus-v26.11.2-notes.txt"),
  "utf8",
);
const GETH_NOTES = readFileSync(
  join(FIXTURES, "geth-v1.17.11-notes.txt"),
  "utf8",
);

describe("parseNimbusSha512", () => {
  it("reads the beacon node sum of each pinned platform", () => {
    expect(parseNimbusSha512(NIMBUS_NOTES)).toEqual({
      "linux-x64":
        "7aa3b116341fddde4f3a395ae1c5754b374da0f9ffbf4093b416bf96371d5788b73848661946c3ba54f459816ac899158b1380ea312d4032e92e5fa61b281eeb",
      "win32-x64":
        "95bf11bdad15c0747c0a1919ffc0419b1f1855f6e242225a7a0fdb87ba95bc0a0e78bb1a8fd8cb56c25c6c860999debf01111dfe3a2e50fb6182bc09431583d4",
      "darwin-arm64":
        "12facb852e4a0447d97606a2bcbd63d9191bdf3b81e1caf055a3371cd9eed07936a510b7439219496a918515475633063bd1380dcbe27354c66b9d6712468c69",
    });
  });

  it("names the platform whose sum is missing", () => {
    const withoutWindows = NIMBUS_NOTES.replace("# Windows AMD64", "# Gone");
    expect(() => parseNimbusSha512(withoutWindows)).toThrow(/win32-x64/);
  });
});

describe("urgencyLine", () => {
  it("copies the Nimbus urgency sentence", () => {
    expect(urgencyLine(NIMBUS_NOTES)).toBe(
      "The Nimbus consensus client `v26.11` release is `high-urgency` for Hoodi due to scheduling its Glamsterdam fork activation, `medium-urgency` for other networks, and otherwise fills in remaining Glamsterdam beacon REST API endpoint implementations.",
    );
  });

  it("ignores the urgency guidelines section", () => {
    const [notes, guidelines] = NIMBUS_NOTES.split("## Urgency guidelines");
    expect(
      urgencyLine(
        `## Notes\n\nNo rating.\n\n## Urgency guidelines${guidelines}`,
      ),
    ).toBeNull();
    expect(notes).toContain("high-urgency");
  });

  it("returns null when the notes have no urgency line", () => {
    expect(urgencyLine(GETH_NOTES)).toBeNull();
  });
});
