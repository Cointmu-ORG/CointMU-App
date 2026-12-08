import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SIGNERS, parseValidSigner, verifyDetached } from "./signatures.js";

const FIXTURES = join(__dirname, "fixtures");
const PAYLOAD = join(FIXTURES, "nimbus-v26.11.2.payload");
const SIGNATURE = join(FIXTURES, "nimbus-v26.11.2.sig");
const NIMBUS_SIGNER = "1E72A466C7FB1B467522FEB63D7A11A0156519DC";
const VALIDSIG_LINE = `[GNUPG:] VALIDSIG ${NIMBUS_SIGNER} 2026-11-30 1796082821 0 4 0 1 10 00 ${NIMBUS_SIGNER}`;

describe("parseValidSigner", () => {
  it("returns the primary key fingerprint of a good signature", () => {
    expect(
      parseValidSigner(
        `[GNUPG:] GOODSIG 3D7A11A0156519DC x\n${VALIDSIG_LINE}\n`,
      ),
    ).toBe(NIMBUS_SIGNER);
  });

  it("refuses a bad signature", () => {
    expect(parseValidSigner("[GNUPG:] BADSIG 3D7A11A0156519DC x\n")).toBeNull();
  });

  it("refuses a good signature from an expired or revoked key", () => {
    expect(
      parseValidSigner(
        `[GNUPG:] EXPKEYSIG 3D7A11A0156519DC x\n${VALIDSIG_LINE}\n`,
      ),
    ).toBeNull();
    expect(
      parseValidSigner(
        `[GNUPG:] REVKEYSIG 3D7A11A0156519DC x\n${VALIDSIG_LINE}\n`,
      ),
    ).toBeNull();
  });
});

describe("verifyDetached", () => {
  it("accepts the signed Nimbus v26.11.2 tag with the pinned key", () => {
    expect(SIGNERS.nimbus.tag).toBe(NIMBUS_SIGNER);
    expect(() =>
      verifyDetached({
        dataPath: PAYLOAD,
        signaturePath: SIGNATURE,
        fingerprint: SIGNERS.nimbus.tag,
      }),
    ).not.toThrow();
  });

  it("refuses the tag when another pinned key is expected", () => {
    expect(() =>
      verifyDetached({
        dataPath: PAYLOAD,
        signaturePath: SIGNATURE,
        fingerprint: SIGNERS.geth["linux-x64"],
      }),
    ).toThrow(/signed by/);
  });

  it("refuses a payload with one changed byte", () => {
    const dir = mkdtempSync(join(tmpdir(), "node-pins-"));
    const tampered = join(dir, "payload");
    const bytes = readFileSync(PAYLOAD);
    bytes[0] ^= 1;
    writeFileSync(tampered, bytes);
    copyFileSync(SIGNATURE, join(dir, "sig"));
    expect(() =>
      verifyDetached({
        dataPath: tampered,
        signaturePath: join(dir, "sig"),
        fingerprint: SIGNERS.nimbus.tag,
      }),
    ).toThrow(/signed by/);
  });
});
