import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { InvalidInput } from "../invalid-input.ts";

const MIN_LENGTH = 12;
const MAX_LENGTH = 128;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/** One of the settings that OWASP recommends for scrypt. It needs 32 MB for each check, which a small server can give. */
const COST = { N: 2 ** 15, r: 8, p: 3 };
const MAX_MEMORY = 64 * 1024 * 1024;

type Cost = typeof COST;

/** The cost is part of the saved text, so a later change of COST does not break the old passwords. */
export async function hashPassword(password: string): Promise<string> {
  const { length } = [...password];
  if (length < MIN_LENGTH) throw new InvalidInput(`password must have at least ${MIN_LENGTH} characters`);
  if (length > MAX_LENGTH) throw new InvalidInput(`password has more than ${MAX_LENGTH} characters`);
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(password, salt, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function isPassword(password: string, saved: string): Promise<boolean> {
  // A longer text is never a password here, and the server must not spend time on it.
  if (password.length > MAX_LENGTH * 2) return false;
  const [name, N, r, p, salt, key] = saved.split("$");
  if (name !== "scrypt" || !salt || !key) throw new Error("The saved password has an unknown format");
  const expected = Buffer.from(key, "base64");
  const actual = await deriveKey(password, Buffer.from(salt, "base64"), { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(actual, expected);
}

function deriveKey(password: string, salt: Buffer, cost: Cost): Promise<Buffer> {
  // Two keyboards can write the same letter, for example "ọ", with different codes.
  const normalized = password.normalize("NFKC");
  return new Promise((resolve, reject) => {
    scrypt(normalized, salt, KEY_BYTES, { ...cost, maxmem: MAX_MEMORY }, (error, key) => (error ? reject(error) : resolve(key)));
  });
}
