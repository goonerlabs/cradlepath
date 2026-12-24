import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, isPassword } from "../src/account/password.ts";

test("only the same password is accepted, and two hashes of it are different", async () => {
  const [first, second] = await Promise.all([hashPassword("correct horse 1"), hashPassword("correct horse 1")]);
  assert.notEqual(first, second);
  assert.equal(first.includes("correct"), false);
  assert.equal(await isPassword("correct horse 1", first), true);
  assert.equal(await isPassword("correct horse 2", first), false);
});

test("the same letter from two keyboards is the same password", async () => {
  assert.equal(await isPassword("\u1ECDm\u1ECD ni mo je", await hashPassword("o\u0323mo\u0323 ni mo je")), true);
});

test("a password that is too short or too long is refused", async () => {
  await assert.rejects(hashPassword("x".repeat(11)), /at least 12/);
  await assert.rejects(hashPassword("x".repeat(129)), /more than 128/);
  assert.equal(await isPassword("x".repeat(100_000), await hashPassword("x".repeat(128))), false);
});

test("a saved password of an unknown format is an error and not a wrong password", async () => {
  await assert.rejects(isPassword("correct horse 1", "md5$abc"), /unknown format/);
});
