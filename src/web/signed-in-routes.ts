import type { FastifyInstance } from "fastify";
import { deleteAccount, exportOwnData } from "../account/own-data.ts";
import { findSignedInParent } from "../account/sign-in.ts";
import { PASSWORD_ROUTE } from "./account-routes.ts";
import type { AppContext } from "./app.ts";
import { addChildRoutes } from "./child-routes.ts";
import { addEmailSettingRoutes } from "./email-routes.ts";
import { NotSignedIn } from "./errors.ts";
import { addFamilyRoutes } from "./family-routes.ts";
import { addPhotoRoutes } from "./photo-routes.ts";
import { endedSessionCookie, readSessionToken } from "./session-cookie.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** Set for each route in addSignedInRoutes, and empty on all other routes. */
    parentId: string;
  }
}

const deleteBody = { type: "object", additionalProperties: false, required: ["password"], properties: { password: { type: "string" } } };

/** The sign-in check is for all the routes in here, so a new route cannot forget it. */
export async function addSignedInRoutes(app: FastifyInstance, context: AppContext): Promise<void> {
  const { pool, now } = context;
  app.decorateRequest("parentId", "");
  app.addHook("onRequest", async (request) => {
    const token = readSessionToken(request.headers.cookie);
    const parentId = token && (await findSignedInParent(pool, { token, now: now() }));
    if (!parentId) throw new NotSignedIn();
    request.parentId = parentId;
  });

  addChildRoutes(app, context);
  addFamilyRoutes(app, context);
  addPhotoRoutes(app, context);
  addEmailSettingRoutes(app, context);

  app.get("/api/export", async (request, reply) => {
    reply.header("content-disposition", 'attachment; filename="cradlepath-export.json"');
    return exportOwnData(pool, { parentId: request.parentId, now: now() });
  });

  app.delete<{ Body: { password: string } }>("/api/account", { ...PASSWORD_ROUTE, schema: { body: deleteBody } }, async (request, reply) => {
    await deleteAccount(pool, { parentId: request.parentId, password: request.body.password, now: now() });
    return reply.code(204).header("set-cookie", endedSessionCookie()).send();
  });
}
