import assert from "node:assert/strict";
import { test } from "node:test";
import { readEmailSettings, resendSender } from "../src/email/sender.ts";
import { chooseReminder, writeReminder } from "../src/reminder/reminders.ts";
import { loadNigeriaSchedule } from "../src/schedule/load.ts";
import { planDoses } from "../src/schedule/plan.ts";

const EMAIL = { to: "a@example.com", subject: "Hello", text: "Text", key: "key-1" };

function answering(status: number, body: object, seen: RequestInit[] = []) {
  return resendSender({ apiKey: "secret", from: "CradlePath <a@example.com>" }, async (_url, init) => {
    seen.push(init ?? {});
    return new Response(JSON.stringify(body), { status });
  });
}

test("the email goes to the service with its key", async () => {
  const seen: RequestInit[] = [];
  await answering(200, { id: "1" }, seen)(EMAIL);
  assert.equal(new Headers(seen[0]!.headers).get("idempotency-key"), "key-1");
  assert.deepEqual(JSON.parse(String(seen[0]!.body)), { from: "CradlePath <a@example.com>", to: ["a@example.com"], subject: "Hello", text: "Text" });
});

test("a key that the service has already means that the email arrived. All other refusals are errors", async () => {
  await answering(409, { name: "invalid_idempotent_request" })(EMAIL);
  for (const [status, name] of [[409, "concurrent_idempotent_requests"], [422, "missing_required_field"], [429, "rate_limit_exceeded"], [500, "x"]] as const) {
    await assert.rejects(answering(status, { name, message: "a@example.com" })(EMAIL), (error: Error) => {
      assert.match(error.message, new RegExp(`${status} ${name}`));
      assert.doesNotMatch(error.message, /@/);
      return true;
    });
  }
});

test("a part of the email settings stops the app, and no settings means no emails", () => {
  const all = { RESEND_API_KEY: "k", EMAIL_FROM: "a@example.com", WEBSITE_URL: "https://example.com/x" };
  assert.equal(readEmailSettings({}), undefined);
  assert.equal(readEmailSettings(all)?.websiteUrl, "https://example.com");
  assert.equal(readEmailSettings({ PRINT_EMAILS: "yes", WEBSITE_URL: "http://localhost:3000" })?.websiteUrl, "http://localhost:3000");
  for (const missing of Object.keys(all)) assert.throws(() => readEmailSettings({ ...all, [missing]: "" }), /together/, missing);
  assert.throws(() => readEmailSettings({ ...all, WEBSITE_URL: "http://example.com" }), /https/);
});

test("a visit gets a reminder three days before, when it is due and when it is late", () => {
  const schedule = loadNigeriaSchedule();
  // An invented child. All birth doses are given, so the next visit is at 6 weeks: 12 February.
  const child = { birthDate: "2030-01-01", given: ["bcg", "hepb-0", "opv-0"].map((doseId) => ({ doseId, date: "2030-01-01" })) };
  const on = (today: string) => chooseReminder(planDoses({ child, schedule, today }), today);
  assert.equal(on("2030-02-08"), undefined);
  assert.deepEqual(on("2030-02-09"), { kind: "soon", visitDate: "2030-02-12" });
  assert.deepEqual(on("2030-02-12"), { kind: "due", visitDate: "2030-02-12" });
  assert.deepEqual(on("2030-02-19"), { kind: "due", visitDate: "2030-02-12" });
  assert.deepEqual(on("2030-02-20"), { kind: "late", visitDate: "2030-02-12" });
});

test("a reminder has the child and the date, but no vaccine name, and the subject has no child", () => {
  const vaccines = loadNigeriaSchedule().series.flatMap((series) => [series.name, ...series.doses.map((dose) => dose.label)]);
  for (const kind of ["soon", "due", "late"] as const) {
    const { subject, text } = writeReminder({ kind, visitDate: "2030-02-12" }, "Baby A", "https://example.com");
    assert.match(text, /Baby A/);
    assert.doesNotMatch(subject, /Baby A/);
    assert.match(text, /https:\/\/example\.com\/#\/account/);
    for (const vaccine of vaccines) assert.ok(!`${subject} ${text}`.includes(vaccine), vaccine);
  }
});
