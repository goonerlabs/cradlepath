import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import type { FastifyInstance, FastifyRequest, FastifyServerOptions } from "fastify";
import type { Pool } from "pg";
import type { Schedule } from "../schedule/types.ts";
import { addAccountRoutes } from "./account-routes.ts";
import { addChildRoutes } from "./child-routes.ts";
import { errorBody, OtherWebsite, sendError } from "./errors.ts";

export interface AppContext {
  pool: Pool;
  schedule: Schedule;
  now: () => Date;
}

const MAX_BODY_BYTES = 16 * 1024;
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const HEADERS = {
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

export async function createApp(context: AppContext, { logger }: Required<Pick<FastifyServerOptions, "logger">>): Promise<FastifyInstance> {
  const app = Fastify({
    logger,
    bodyLimit: MAX_BODY_BYTES,
    // Only a proxy on this computer can tell the address of the visitor. From others it could be false.
    trustProxy: "loopback",
    // A wrong type or an unknown field is refused. The default changes or removes it with no message.
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } },
  });
  app.removeContentTypeParser("text/plain");
  app.setErrorHandler(sendError);
  app.setNotFoundHandler((_request, reply) => reply.code(404).send(errorBody("NotFound", "There is nothing at this address")));

  app.addHook("onRequest", async (request, reply) => {
    reply.headers(HEADERS);
    if (!READ_METHODS.has(request.method) && isFromOtherWebsite(request)) throw new OtherWebsite();
  });
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });

  app.get("/api/health", async () => {
    await context.pool.query("SELECT 1");
    return { status: "ok" };
  });
  addAccountRoutes(app, context);
  await app.register(addChildRoutes, context);
  return app;
}

/** A browser always tells where a changing request comes from. A program that sends neither header has no cookie to steal. */
function isFromOtherWebsite({ headers, host }: FastifyRequest): boolean {
  const site = headers["sec-fetch-site"];
  if (site) return site !== "same-origin" && site !== "none";
  if (!headers.origin) return false;
  return !URL.canParse(headers.origin) || new URL(headers.origin).host !== host;
}
