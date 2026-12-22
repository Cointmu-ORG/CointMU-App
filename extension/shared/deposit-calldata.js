"use strict";

/**
 * Reads the call data of the beacon deposit contract's only payable function,
 * deposit(bytes,bytes,bytes,bytes32), for the approval popup.
 */

const DEPOSIT_SELECTOR = "22895118";
const HEX_RADIX = 16;
const WORD_HEX_LENGTH = 64;

/**
 * @param {number} value
 * @returns {string} The value as one 32-byte ABI word.
 */
const word = (value) =>
  value.toString(HEX_RADIX).padStart(WORD_HEX_LENGTH, "0");

const PUBKEY_OFFSET = 0x80;
const CREDENTIALS_OFFSET = 0xe0;
const SIGNATURE_OFFSET = 0x120;
const PUBKEY_BYTES = 48;
const CREDENTIALS_BYTES = 32;
const SIGNATURE_BYTES = 96;

// The one canonical encoding of a valid deposit. Anything else stays raw data,
// so the popup never shows fields the contract would read differently.
const DEPOSIT_CALLDATA = new RegExp(
  [
    `^0x${DEPOSIT_SELECTOR}`,
    word(PUBKEY_OFFSET),
    word(CREDENTIALS_OFFSET),
    word(SIGNATURE_OFFSET),
    "[0-9a-f]{64}",
    word(PUBKEY_BYTES),
    "(?<pubkey>[0-9a-f]{96})0{32}",
    word(CREDENTIALS_BYTES),
    "(?<credentials>[0-9a-f]{64})",
    word(SIGNATURE_BYTES),
    "[0-9a-f]{192}$",
  ].join(""),
);

/**
 * @param {unknown} data - Transaction calldata.
 * @returns {{ pubkey: string, withdrawalCredentials: string } | null} The
 * deposit's fields, or null when this is not a well-formed deposit call.
 */
export function decodeDepositCalldata(data) {
  if (typeof data !== "string") return null;
  const fields = DEPOSIT_CALLDATA.exec(data.toLowerCase())?.groups;
  if (!fields) return null;
  return {
    pubkey: `0x${fields.pubkey}`,
    withdrawalCredentials: `0x${fields.credentials}`,
  };
}
