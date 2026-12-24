import type { FastifyInstance, FastifyRequest } from "fastify";
import { findSignedInParent } from "../account/sign-in.ts";
import { findCalendarLink, makeCalendarLink, stopCalendarLink } from "../calendar/calendar-link.ts";
import {
  addChild, changeDetails, correctDose, listChildren, planForChild, readChild, recordDose, removeDose,
} from "../record/child-records.ts";
import type { Access, ChildDetails, RecordedDose } from "../record/child-records.ts";
import type { AppContext } from "./app.ts";
import { NotSignedIn } from "./errors.ts";
import { readSessionToken } from "./session-cookie.ts";
import { clinicDay } from "./today.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** Set for each route in addChildRoutes, and empty on all other routes. */
    parentId: string;
  }
}

interface ChildParams { childId: string }
interface DoseParams extends ChildParams { doseId: string }

const text = { type: "string" };
const detailsBody = {
  type: "object",
  additionalProperties: false,
  required: ["label", "birthDate"],
  properties: { label: text, birthDate: text, sex: { enum: ["girl", "boy"] }, regionalSeries: { type: "array", maxItems: 20, items: text } },
};
const correctedDoseBody = {
  type: "object",
  additionalProperties: false,
  required: ["date"],
  properties: { date: text, place: text, batchNumber: text },
};
const doseBody = { ...correctedDoseBody, required: ["doseId", "date"], properties: { ...correctedDoseBody.properties, doseId: text } };

/** The sign-in check is for all the routes in here, so a new route cannot forget it. */
export async function addChildRoutes(app: FastifyInstance, { pool, schedule, now }: AppContext): Promise<void> {
  const context = { pool, schedule };
  const today = (): string => clinicDay(now());

  app.decorateRequest("parentId", "");
  app.addHook("onRequest", async (request) => {
    const token = readSessionToken(request.headers.cookie);
    const parentId = token && (await findSignedInParent(pool, { token, now: now() }));
    if (!parentId) throw new NotSignedIn();
    request.parentId = parentId;
  });

  app.get("/api/children", async (request) => ({ children: await listChildren(context, request.parentId) }));

  app.post<{ Body: ChildDetails }>("/api/children", { schema: { body: detailsBody } }, async (request, reply) => {
    const id = await addChild(context, { parentId: request.parentId, details: request.body, today: today() });
    return reply.code(201).send({ id });
  });

  app.get<{ Params: ChildParams }>("/api/children/:childId", async (request) => readChild(context, accessOf(request)));

  app.put<{ Params: ChildParams; Body: ChildDetails }>("/api/children/:childId", { schema: { body: detailsBody } }, async (request, reply) => {
    await changeDetails(context, { access: accessOf(request), details: request.body, today: today() });
    return reply.code(204).send();
  });

  app.get<{ Params: ChildParams }>("/api/children/:childId/plan", async (request) => planForChild(context, { access: accessOf(request), today: today() }));

  app.post<{ Params: ChildParams; Body: RecordedDose }>("/api/children/:childId/doses", { schema: { body: doseBody } }, async (request, reply) => {
    await recordDose(context, { access: accessOf(request), dose: request.body, today: today() });
    return reply.code(204).send();
  });

  app.put<{ Params: DoseParams; Body: Omit<RecordedDose, "doseId"> }>(
    "/api/children/:childId/doses/:doseId",
    { schema: { body: correctedDoseBody } },
    async (request, reply) => {
      const dose = { ...request.body, doseId: request.params.doseId };
      await correctDose(context, { access: accessOf(request), dose, today: today() });
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: DoseParams }>("/api/children/:childId/doses/:doseId", async (request, reply) => {
    await removeDose(context, { access: accessOf(request), doseId: request.params.doseId, today: today() });
    return reply.code(204).send();
  });

  app.get<{ Params: ChildParams }>("/api/children/:childId/calendar-link", async (request) => {
    const link = await findCalendarLink(pool, accessOf(request));
    return { createdAt: link?.createdAt ?? null };
  });

  app.post<{ Params: ChildParams }>("/api/children/:childId/calendar-link", async (request, reply) => {
    const token = await makeCalendarLink(pool, { access: accessOf(request), now: now() });
    return reply.code(201).send({ path: `/calendar/${token}.ics` });
  });

  app.delete<{ Params: ChildParams }>("/api/children/:childId/calendar-link", async (request, reply) => {
    await stopCalendarLink(pool, accessOf(request));
    return reply.code(204).send();
  });
}

function accessOf(request: FastifyRequest<{ Params: ChildParams }>): Access {
  return { parentId: request.parentId, childId: request.params.childId };
}
