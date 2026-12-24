import type { FastifyInstance } from "fastify";
import { acceptInvitation, inviteParent, leaveChild } from "../record/family.ts";
import type { AppContext } from "./app.ts";
import { accessOf } from "./child-routes.ts";
import type { ChildParams } from "./child-routes.ts";

const acceptBody = { type: "object", additionalProperties: false, required: ["token"], properties: { token: { type: "string" } } };

export function addFamilyRoutes(app: FastifyInstance, { pool, now }: AppContext): void {
  app.post<{ Params: ChildParams }>("/api/children/:childId/invitation", async (request, reply) =>
    reply.code(201).send(await inviteParent(pool, { access: accessOf(request), now: now() })));

  app.post<{ Body: { token: string } }>("/api/invitations/accept", { schema: { body: acceptBody } }, async (request) =>
    acceptInvitation(pool, { token: request.body.token, parentId: request.parentId, now: now() }));

  app.delete<{ Params: ChildParams }>("/api/children/:childId", async (request) => leaveChild(pool, accessOf(request)));
}
