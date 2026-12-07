import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

/** @returns The hex sha256 of the file's bytes, read as a stream. */
export async function sha256OfFile(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
