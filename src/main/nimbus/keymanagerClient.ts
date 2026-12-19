/**
 * Nimbus's keymanager API (N11, design 3.4): the only caller, main process
 * only. The route table is the allowlist; nothing takes a path or a URL.
 */
import { readFile } from "node:fs/promises";

export const KEYMANAGER_TIMEOUT_MS = 5000;

export const KeymanagerCommand = {
  LIST_KEYSTORES: "LIST_KEYSTORES",
  DELETE_KEYSTORES: "DELETE_KEYSTORES",
  GET_FEE_RECIPIENT: "GET_FEE_RECIPIENT",
  SET_FEE_RECIPIENT: "SET_FEE_RECIPIENT",
} as const;
export type KeymanagerCommand =
  (typeof KeymanagerCommand)[keyof typeof KeymanagerCommand];

export interface KeymanagerDeps {
  /** The keymanager port of the running Nimbus. */
  readonly port: () => number;
  readonly tokenPath: string;
  readonly fetch: typeof fetch;
}

/** A failed call. Names the command and the status, never the request. */
export class KeymanagerError extends Error {
  override name = "KeymanagerError";

  constructor(
    readonly command: KeymanagerCommand,
    readonly status: number | null,
  ) {
    super(`Keymanager ${command} failed (${status ?? "no answer"})`);
  }
}

export interface KeymanagerClient {
  listKeystores(): Promise<string[]>;
  /** @returns Nimbus's answer with the EIP-3076 data (phase 14). */
  deleteKeystores(pubkeys: readonly string[]): Promise<unknown>;
  getFeeRecipient(pubkey: string): Promise<string>;
  setFeeRecipient(pubkey: string, address: string): Promise<void>;
}

const LOCALHOST_ADDR = "127.0.0.1";
const PUBKEY = /^0x[0-9a-f]{96}$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const KEYSTORES_PATH = "/eth/v1/keystores";

interface Route {
  readonly method: "GET" | "POST" | "DELETE";
  readonly path: (pubkey: string) => string;
}

const feeRecipientPath = (pubkey: string): string =>
  `/eth/v1/validator/${pubkey}/feerecipient`;

const ROUTES: Readonly<Record<KeymanagerCommand, Route>> = Object.freeze({
  LIST_KEYSTORES: { method: "GET", path: () => KEYSTORES_PATH },
  DELETE_KEYSTORES: { method: "DELETE", path: () => KEYSTORES_PATH },
  GET_FEE_RECIPIENT: { method: "GET", path: feeRecipientPath },
  SET_FEE_RECIPIENT: { method: "POST", path: feeRecipientPath },
});

interface Request {
  readonly pubkey?: string;
  readonly body?: unknown;
}

function checkPubkey(pubkey: string): string {
  if (!PUBKEY.test(pubkey)) throw new TypeError("keymanager: invalid pubkey");
  return pubkey;
}

function checkAddress(address: string): string {
  if (!ADDRESS.test(address)) {
    throw new TypeError("keymanager: invalid fee recipient");
  }
  return address;
}

async function send(
  deps: KeymanagerDeps,
  command: KeymanagerCommand,
  { pubkey = "", body }: Request,
): Promise<Response> {
  const route = ROUTES[command];
  // Read per call: prepareNodeFiles may have replaced a malformed token.
  const token = (await readFile(deps.tokenPath, "utf8")).trim();
  let response: Response;
  try {
    response = await deps.fetch(
      `http://${LOCALHOST_ADDR}:${deps.port()}${route.path(pubkey)}`,
      {
        method: route.method,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(KEYMANAGER_TIMEOUT_MS),
      },
    );
  } catch {
    // The cause can name the URL or the headers, so it is dropped on purpose.
    throw new KeymanagerError(command, null);
  }
  if (!response.ok) throw new KeymanagerError(command, response.status);
  return response;
}

/** Reads the answer with `pick`, which throws or gives undefined on another shape. */
async function readAnswer<T>(
  command: KeymanagerCommand,
  response: Response,
  pick: (json: unknown) => T | undefined,
): Promise<T> {
  let value: T | undefined;
  try {
    value = pick(await response.json());
  } catch {
    value = undefined;
  }
  if (value === undefined) throw new KeymanagerError(command, response.status);
  return value;
}

function pickPubkeys(json: unknown): string[] {
  const { data } = json as { data: { validating_pubkey: string }[] };
  return data.map((key) => key.validating_pubkey.toLowerCase());
}

function pickFeeRecipient(json: unknown): string | undefined {
  const { data } = json as { data: { ethaddress?: unknown } };
  const address = data.ethaddress;
  return typeof address === "string" && ADDRESS.test(address)
    ? address
    : undefined;
}

/**
 * @param deps - The port, the token file and fetch.
 * @returns The client. Its methods throw TypeError for a malformed argument
 *   and KeymanagerError for a failed call.
 */
export function createKeymanagerClient(deps: KeymanagerDeps): KeymanagerClient {
  return {
    async listKeystores() {
      const command = KeymanagerCommand.LIST_KEYSTORES;
      return readAnswer(command, await send(deps, command, {}), pickPubkeys);
    },
    async deleteKeystores(pubkeys) {
      const command = KeymanagerCommand.DELETE_KEYSTORES;
      const body = { pubkeys: pubkeys.map(checkPubkey) };
      return readAnswer(
        command,
        await send(deps, command, { body }),
        (json) => json,
      );
    },
    async getFeeRecipient(pubkey) {
      const command = KeymanagerCommand.GET_FEE_RECIPIENT;
      const request = { pubkey: checkPubkey(pubkey) };
      return readAnswer(
        command,
        await send(deps, command, request),
        pickFeeRecipient,
      );
    },
    async setFeeRecipient(pubkey, address) {
      await send(deps, KeymanagerCommand.SET_FEE_RECIPIENT, {
        pubkey: checkPubkey(pubkey),
        body: { ethaddress: checkAddress(address) },
      });
    },
  };
}
