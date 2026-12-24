import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { FastifyInstance, InjectOptions } from "fastify";
import { CONSENT } from "../../src/account/consent.ts";
import { migrate } from "../../src/database/migrate.ts";
import { loadNigeriaSchedule } from "../../src/schedule/load.ts";
import { createApp } from "../../src/web/app.ts";
import type { AppContext } from "../../src/web/app.ts";
import { openTestDatabase } from "./test-database.ts";
import type { TestDatabase } from "./test-database.ts";

// All children in these tests are invented.
const PASSWORD = "correct horse 1";
const BABY = { label: "Baby A", birthDate: "2030-01-01", sex: "girl" };

let database: TestDatabase;
let context: AppContext;
let app: FastifyInstance;
let now = new Date("2030-03-01T08:00:00Z");
const logLines: string[] = [];

before(async () => {
  database = await openTestDatabase();
  await migrate(database.pool);
  context = { pool: database.pool, schedule: loadNigeriaSchedule(), now: () => now };
  app = await createApp(context, { write: (line) => void logLines.push(line) });
});
after(async () => {
  await app?.close();
  await database?.close();
});

type Send = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: object) => ReturnType<typeof request>;

async function request(options: InjectOptions) {
  const { statusCode, headers, body } = await app.inject(options);
  return { status: statusCode, headers, body: String(headers["content-type"]).startsWith("application/json") ? JSON.parse(body) : body };
}

function sendWith(cookie: string): Send {
  return (method, url, body) => request({ method, url, headers: { cookie }, ...(body && { payload: body }) });
}

const cookieOf = (response: { headers: Record<string, unknown> }): string => String(response.headers["set-cookie"]).split(";")[0] ?? "";

async function newParent(): Promise<Send> {
  const email = `${randomUUID()}@example.com`;
  // Each parent has another address, so that the limit for one address does not stop the tests.
  const remoteAddress = `10.0.0.${Math.floor(Math.random() * 250) + 1}`;
  const response = await request({ method: "POST", url: "/api/account", remoteAddress, payload: { email, password: PASSWORD, consentVersion: CONSENT.version } });
  assert.equal(response.status, 201);
  return sendWith(cookieOf(response));
}

async function newChild(send: Send): Promise<string> {
  const { status, body } = await send("POST", "/api/children", BABY);
  assert.equal(status, 201);
  return `/api/children/${body.id}`;
}

test("a parent signs up, adds a child, records a dose and gets the plan", async () => {
  const send = await newParent();
  const child = await newChild(send);
  assert.deepEqual((await send("GET", "/api/children")).body.children.map((entry: { label: string }) => entry.label), ["Baby A"]);

  assert.equal((await send("POST", `${child}/doses`, { doseId: "penta-1", date: "2030-02-20", place: "Clinic A" })).status, 204);
  const { body: plan } = await send("GET", `${child}/plan`);
  assert.equal(plan.doses.find((dose: { doseId: string }) => dose.doseId === "penta-2").date, "2030-03-20");

  assert.equal((await send("PUT", `${child}/doses/penta-1`, { date: "2030-02-21" })).status, 204);
  assert.deepEqual((await send("GET", child)).body.given, [{ doseId: "penta-1", date: "2030-02-21" }]);
  assert.equal((await send("DELETE", `${child}/doses/penta-1`)).status, 204);
  assert.equal((await send("PUT", child, { ...BABY, label: "Baby B" })).status, 204);
  const { body: record } = await send("GET", child);
  assert.deepEqual([record.label, record.given], ["Baby B", []]);
});

test("the session cookie is closed to scripts and other websites, and sign-out ends it", async () => {
  const account = { email: "cookie@example.com", password: PASSWORD };
  await request({ method: "POST", url: "/api/account", payload: { ...account, consentVersion: CONSENT.version } });
  const signedIn = await request({ method: "POST", url: "/api/session", payload: account });
  assert.match(String(signedIn.headers["set-cookie"]), /^__Host-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Expires=Sun, 31 Mar 2030 08:00:00 GMT$/);
  assert.deepEqual(Object.keys(signedIn.body), ["expiresAt"]);

  const send = sendWith(`other=1; ${cookieOf(signedIn)}`);
  assert.equal((await send("GET", "/api/children")).status, 200);
  const signedOut = await send("DELETE", "/api/session");
  assert.match(String(signedOut.headers["set-cookie"]), /^__Host-session=;.*Max-Age=0$/);
  assert.equal((await send("GET", "/api/children")).status, 401);
});

test("each child route asks for a sign-in", async () => {
  const child = `/api/children/${randomUUID()}`;
  const routes: [InjectOptions["method"], string][] = [
    ["GET", "/api/children"], ["POST", "/api/children"], ["GET", child], ["PUT", child], ["GET", `${child}/plan`],
    ["POST", `${child}/doses`], ["PUT", `${child}/doses/bcg`], ["DELETE", `${child}/doses/bcg`],
    ["GET", `${child}/calendar-link`], ["POST", `${child}/calendar-link`], ["DELETE", `${child}/calendar-link`],
  ];
  for (const cookie of ["", "__Host-session=", "__Host-session=wrong"]) {
    for (const [method, url] of routes) {
      const { status, body } = await request({ method: method ?? "GET", url, headers: { cookie } });
      assert.deepEqual([status, body.error.code], [401, "NotSignedIn"], `${method} ${url}`);
    }
  }
});

test("a parent cannot see or change the child of another parent", async () => {
  const child = await newChild(await newParent());
  const stranger = await newParent();
  const attempts = [
    stranger("GET", child), stranger("GET", `${child}/plan`), stranger("PUT", child, BABY),
    stranger("POST", `${child}/doses`, { doseId: "bcg", date: "2030-01-01" }),
    stranger("PUT", `${child}/doses/bcg`, { date: "2030-01-01" }), stranger("DELETE", `${child}/doses/bcg`),
    stranger("GET", `${child}/calendar-link`), stranger("POST", `${child}/calendar-link`), stranger("DELETE", `${child}/calendar-link`),
  ];
  for (const { status, body } of await Promise.all(attempts)) assert.deepEqual([status, body.error.code], [404, "ChildNotFound"]);
  assert.deepEqual((await stranger("GET", "/api/children")).body, { children: [] });
});

test("a wrong body gets status 400 and a message, and changes nothing", async () => {
  const send = await newParent();
  const child = await newChild(send);
  const wrong: [object, RegExp][] = [
    [{ doseId: "bcg" }, /required property 'date'/],
    [{ doseId: "bcg", date: 20300101 }, /date must be string/],
    [{ doseId: "bcg", date: "2030-01-01", recordedBy: "x" }, /additional properties/],
    [{ doseId: "bcg", date: "2030-03-02" }, /bcg is in the future/],
  ];
  for (const [body, message] of wrong) {
    const response = await send("POST", `${child}/doses`, body);
    assert.equal(response.status, 400);
    assert.match(response.body.error.message, message);
  }
  assert.deepEqual((await send("GET", child)).body.given, []);
  assert.equal((await send("POST", "/api/children", { ...BABY, label: "x".repeat(20_000) })).status, 413);
  const form = await request({ method: "POST", url: "/api/session", headers: { "content-type": "text/plain" }, payload: "{}" });
  assert.equal(form.status, 415);
});

test("a calendar app reads the link without a sign-in, and the calendar follows each change", async () => {
  const send = await newParent();
  const child = await newChild(send);
  assert.deepEqual((await send("GET", `${child}/calendar-link`)).body, { createdAt: null });
  const { status, body: link } = await send("POST", `${child}/calendar-link`);
  assert.equal(status, 201);
  assert.deepEqual((await send("GET", `${child}/calendar-link`)).body, { createdAt: now.toISOString() });

  const open = () => request({ method: "GET", url: link.path });
  const before = await open();
  assert.equal(before.headers["content-type"], "text/calendar; charset=utf-8");
  assert.match(before.body, /SUMMARY:Vaccines late: Baby A/);
  assert.doesNotMatch(before.body, /DTSTART;VALUE=DATE:20300320/);
  await send("POST", `${child}/doses`, { doseId: "penta-1", date: "2030-02-20" });
  assert.match((await open()).body, /DTSTART;VALUE=DATE:20300320/);
  assert.equal(logLines.join("").includes(link.path.slice(10, 40)), false, "the secret is in the log");
});

test("a new link stops the old one, and a stopped link opens nothing", async () => {
  const send = await newParent();
  const child = await newChild(send);
  const make = async (): Promise<string> => (await send("POST", `${child}/calendar-link`)).body.path;
  const open = async (url: string): Promise<number> => (await request({ method: "GET", url })).status;
  const first = await make();
  const second = await make();
  assert.deepEqual([await open(first), await open(second)], [404, 200]);
  assert.equal((await send("DELETE", `${child}/calendar-link`)).status, 204);
  assert.equal(await open(second), 404);
  assert.equal(await open("/calendar/wrong.ics"), 404);
});

test("today is the day in Nigeria", async () => {
  const send = await newParent();
  const child = await newChild(send);
  const before = now;
  try {
    now = new Date("2030-03-01T23:30:00Z");
    assert.equal((await send("POST", `${child}/doses`, { doseId: "bcg", date: "2030-03-02" })).status, 204);
  } finally {
    now = before;
  }
});

test("a change that comes from another website is refused", async () => {
  const from = (headers: Record<string, string>, method: "GET" | "DELETE" = "DELETE") =>
    request({ method, url: method === "GET" ? "/api/consent" : "/api/session", headers: { host: "cradle.example", ...headers } }).then(({ status }) => status);
  assert.equal(await from({ "sec-fetch-site": "cross-site" }), 403);
  assert.equal(await from({ "sec-fetch-site": "same-site" }), 403);
  assert.equal(await from({ origin: "https://bad.example" }), 403);
  assert.equal(await from({ origin: "null" }), 403);
  assert.equal(await from({ "sec-fetch-site": "same-origin" }), 204);
  assert.equal(await from({ origin: "https://cradle.example" }), 204);
  assert.equal(await from({}), 204);
  assert.equal(await from({ "sec-fetch-site": "cross-site" }, "GET"), 200);
});

test("sign-in errors have their own status, and the wait is in the answer", async () => {
  const account = { email: "errors@example.com", password: PASSWORD };
  const signUp = () => request({ method: "POST", url: "/api/account", payload: { ...account, consentVersion: CONSENT.version } });
  assert.equal((await signUp()).status, 201);
  assert.equal((await signUp()).status, 409);
  const attempt = () => request({ method: "POST", url: "/api/session", remoteAddress: "10.1.0.1", payload: { ...account, password: "wrong horse 11" } });
  const answers = await Promise.all(Array.from({ length: 11 }, attempt));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [...Array(10).fill(401), 429]);
  assert.equal(answers.find(({ status }) => status === 429)?.headers["retry-after"], "900");
});

test("one address can ask for only 20 password checks in a minute", async () => {
  // The body is wrong, so that no slow password check runs. The limit counts the request before that.
  const ask = (remoteAddress: string) => request({ method: "POST", url: "/api/session", remoteAddress, payload: {} }).then(({ status }) => status);
  for (let count = 0; count < 20; count++) assert.equal(await ask("10.2.0.1"), 400);
  assert.equal(await ask("10.2.0.1"), 429);
  assert.equal(await ask("10.2.0.2"), 400);
});

test("an error on our side tells the visitor nothing, and the log has no private data", async () => {
  const secret = "private-value-7";
  const pool = { query: () => Promise.reject(Object.assign(new Error("broken"), { code: "23505", detail: `Key (email)=(${secret})` })) };
  const broken = await createApp({ ...context, pool: pool as unknown as AppContext["pool"] }, { write: (line) => void logLines.push(line) });
  const response = await broken.inject({ method: "GET", url: "/api/health" });
  await broken.close();
  assert.equal(response.statusCode, 500);
  assert.equal(response.json().error.message, "Something went wrong. Try again later.");
  const log = logLines.join("");
  assert.match(log, /"code":"23505"/);
  for (const text of [secret, PASSWORD, "__Host-session"]) assert.equal(log.includes(text), false, text);
});

test("each answer has the safety headers, also an error", async () => {
  for (const url of ["/api/health", "/api/children", "/nothing"]) {
    const { headers } = await request({ method: "GET", url });
    assert.equal(headers["cache-control"], "no-store", url);
    assert.equal(headers["x-content-type-options"], "nosniff", url);
  }
});
