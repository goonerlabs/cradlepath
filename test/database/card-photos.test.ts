import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { CONSENT } from "../../src/account/consent.ts";
import { loadClinics } from "../../src/clinics/load.ts";
import { migrate } from "../../src/database/migrate.ts";
import { MAX_PHOTO_BYTES, MAX_PHOTOS } from "../../src/record/card-photos.ts";
import { loadNigeriaSchedule } from "../../src/schedule/load.ts";
import { createApp } from "../../src/web/app.ts";
import { jpegWith } from "../jpeg-file.ts";
import { openTestDatabase } from "./test-database.ts";
import type { TestDatabase } from "./test-database.ts";

const NOW = new Date("2030-03-01T08:00:00Z");
const PHOTO = jpegWith();

let database: TestDatabase;
let app: FastifyInstance;

before(async () => {
  database = await openTestDatabase();
  await migrate(database.pool);
  app = await createApp({ pool: database.pool, schedule: loadNigeriaSchedule(), clinics: loadClinics(), now: () => NOW }, { write: () => {} });
});
after(async () => {
  await app?.close();
  await database?.close();
});

async function newParent() {
  const payload = { email: `${randomUUID()}@example.com`, password: "correct horse 1", consentVersion: CONSENT.version };
  const { headers } = await app.inject({ method: "POST", url: "/api/account", payload });
  const cookie = String(headers["set-cookie"]).split(";")[0] ?? "";
  // Each parent has another address, because one address can add only some photos in an hour.
  const remoteAddress = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}`;
  return {
    send: (method: "GET" | "POST" | "DELETE", url: string, payload?: object) => app.inject({ method, url, remoteAddress, headers: { cookie }, ...(payload && { payload }) }),
    upload: (url: string, file: Buffer, type = "image/jpeg") => app.inject({ method: "POST", url, remoteAddress, headers: { cookie, "content-type": type }, payload: file }),
  };
}
type Parent = Awaited<ReturnType<typeof newParent>>;

async function newChild(parent: Parent): Promise<string> {
  const response = await parent.send("POST", "/api/children", { label: "Baby A", birthDate: "2030-01-01" });
  return `/api/children/${response.json().id}`;
}

const countPhotos = async (child: string): Promise<number> =>
  (await database.pool.query("SELECT 1 FROM card_photo WHERE child_id = $1", [child.split("/").at(-1)])).rows.length;

test("a parent adds a photo, sees the same file, and removes it", async () => {
  const parent = await newParent();
  const child = await newChild(parent);
  const added = await parent.upload(`${child}/photos`, PHOTO);
  assert.equal(added.statusCode, 201);
  const { id } = added.json();
  assert.deepEqual((await parent.send("GET", `${child}/photos`)).json(), { photos: [{ id, addedAt: NOW.toISOString() }] });

  const photo = await parent.send("GET", `${child}/photos/${id}`);
  assert.deepEqual(photo.rawPayload, PHOTO);
  assert.equal(photo.headers["content-type"], "image/jpeg");
  assert.equal(photo.headers["cache-control"], "no-store");
  assert.equal(photo.headers["x-content-type-options"], "nosniff");

  assert.equal((await parent.send("DELETE", `${child}/photos/${id}`)).statusCode, 204);
  for (const method of ["GET", "DELETE"] as const) {
    const gone = await parent.send(method, `${child}/photos/${id}`);
    assert.deepEqual([gone.statusCode, gone.json().error.code], [404, "PhotoNotFound"]);
  }
});

test("another parent cannot see, add or remove a photo, also through their own child", async () => {
  const [owner, stranger] = await Promise.all([newParent(), newParent()]);
  const child = await newChild(owner);
  const { id } = (await owner.upload(`${child}/photos`, PHOTO)).json();
  const answers = await Promise.all([
    stranger.send("GET", `${child}/photos`), stranger.upload(`${child}/photos`, PHOTO),
    stranger.send("GET", `${child}/photos/${id}`), stranger.send("DELETE", `${child}/photos/${id}`),
  ]);
  for (const answer of answers) assert.deepEqual([answer.statusCode, answer.json().error.code], [404, "ChildNotFound"]);

  const ownChild = await newChild(stranger);
  for (const method of ["GET", "DELETE"] as const) assert.equal((await stranger.send(method, `${ownChild}/photos/${id}`)).statusCode, 404);
  assert.equal(await countPhotos(child), 1);
});

test("a file with hidden data, of another type or too large is refused and not kept", async () => {
  const parent = await newParent();
  const url = `${await newChild(parent)}/photos`;
  const withPlace = await parent.upload(url, jpegWith({ marker: 0xe1, text: "Exif GPS" }));
  assert.equal(withPlace.statusCode, 400);
  assert.match(withPlace.json().error.message, /hidden data/);
  assert.equal((await parent.upload(url, PHOTO, "image/png")).statusCode, 415);
  assert.equal((await parent.send("POST", url, { photo: "x" })).statusCode, 400);
  assert.equal((await parent.upload(url, Buffer.alloc(MAX_PHOTO_BYTES + 1))).statusCode, 413);
  assert.deepEqual((await parent.send("GET", url)).json(), { photos: [] });
});

test("a child has a maximum number of photos, also when they come at the same moment", async () => {
  const parent = await newParent();
  const child = await newChild(parent);
  const answers = await Promise.all(Array.from({ length: MAX_PHOTOS + 3 }, () => parent.upload(`${child}/photos`, PHOTO)));
  assert.equal(answers.filter((answer) => answer.statusCode === 201).length, MAX_PHOTOS);
  assert.equal(await countPhotos(child), MAX_PHOTOS);
});

test("the export has the photos, and a deleted record has none", async () => {
  const parent = await newParent();
  const child = await newChild(parent);
  await parent.upload(`${child}/photos`, PHOTO);
  const [exported] = (await parent.send("GET", "/api/export")).json().children;
  assert.deepEqual(exported.photos, [{ addedAt: NOW.toISOString(), jpegBase64: PHOTO.toString("base64") }]);
  assert.equal((await parent.send("DELETE", child)).statusCode, 200);
  assert.equal(await countPhotos(child), 0);
});
