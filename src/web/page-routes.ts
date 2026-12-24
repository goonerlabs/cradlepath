import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";

const FOLDER = new URL("../../public/", import.meta.url);
const SCRIPT = "text/javascript; charset=utf-8";
/** Only our own files run. A script that gets into a page by a fault in the code does not run. */
const PAGE_POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "img-src 'self'",
  "form-action 'none'", "base-uri 'none'", "frame-ancestors 'none'",
].join("; ");

/** Reads the pages one time, at the start. Only the files in this list can be opened from outside. */
export async function addPageRoutes(app: FastifyInstance): Promise<void> {
  const scripts = (await readdir(new URL("app/", FOLDER))).filter((name) => name.endsWith(".js"));
  const files = [
    { url: "/", file: "index.html", type: "text/html; charset=utf-8" },
    { url: "/style.css", file: "style.css", type: "text/css; charset=utf-8" },
    { url: "/icon.svg", file: "icon.svg", type: "image/svg+xml" },
    ...scripts.map((name) => ({ url: `/app/${name}`, file: `app/${name}`, type: SCRIPT })),
  ];
  for (const { url, file, type } of files) {
    addFile(app, { url, type, content: await readFile(new URL(file, FOLDER)) });
  }
}

/** Content that is the same for each visitor. The browser keeps it, but asks each time if it is still the newest one. */
export function addFile(app: FastifyInstance, { url, type, content }: { url: string; type: string; content: Buffer | string }): void {
  const etag = `"${createHash("sha256").update(content).digest("base64url")}"`;
  app.get(url, async (request, reply) => {
    reply.headers({ etag, "cache-control": "no-cache", "content-security-policy": PAGE_POLICY });
    if (request.headers["if-none-match"] === etag) return reply.code(304).send();
    return reply.type(type).send(content);
  });
}
