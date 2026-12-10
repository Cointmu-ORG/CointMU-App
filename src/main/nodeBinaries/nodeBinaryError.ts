/** Why getting or checking a node binary (geth, Nimbus) failed. */
export const NodeBinaryErrorCode = {
  /** No pinned build for this OS and CPU. */
  UNSUPPORTED_PLATFORM: "UNSUPPORTED_PLATFORM",
  DOWNLOAD_FAILED: "DOWNLOAD_FAILED",
  /** An archive or binary does not match its pinned sha256. */
  VERIFICATION_FAILED: "VERIFICATION_FAILED",
  EXTRACT_FAILED: "EXTRACT_FAILED",
  NOT_INSTALLED: "NOT_INSTALLED",
  /** The user said no to the download. */
  DECLINED: "DECLINED",
} as const;

export type NodeBinaryErrorCode =
  (typeof NodeBinaryErrorCode)[keyof typeof NodeBinaryErrorCode];

/** Node's fs error code for a file or directory that does not exist. */
export const FILE_NOT_FOUND_CODE = "ENOENT";

// Doc 2.2 fixes this text.
export const VERIFICATION_FAILED_MESSAGE = "Download failed verification";

/** A node binary failure; `code` says which. */
export class NodeBinaryError extends Error {
  readonly code: NodeBinaryErrorCode;

  constructor(code: NodeBinaryErrorCode, message: string) {
    super(message);
    this.name = "NodeBinaryError";
    this.code = code;
  }
}

/** @returns The error for a hash mismatch, with the fixed doc 2.2 text. */
export function verificationFailed(): NodeBinaryError {
  return new NodeBinaryError(
    NodeBinaryErrorCode.VERIFICATION_FAILED,
    VERIFICATION_FAILED_MESSAGE,
  );
}
