import { createHash, randomBytes } from "node:crypto";

const TOKEN_BYTES = 32;

/** A secret that opens something without a password. Only its hash goes to the database. */
export function newToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}
