import type { FastifyInstance } from "fastify";
import { openCalendarLink } from "../calendar/calendar-link.ts";
import type { AppContext } from "./app.ts";
import { errorBody } from "./errors.ts";
import { clinicDay } from "../schedule/clinic-time.ts";

/** The address that a calendar app reads. An app cannot sign in, so the token in the address is the key. */
export function addCalendarRoutes(app: FastifyInstance, context: AppContext): void {
  app.get<{ Params: { token: string } }>("/calendar/:token.ics", async (request, reply) => {
    const now = context.now();
    const file = await openCalendarLink(context, { token: request.params.token, today: clinicDay(now), now });
    if (file === undefined) return reply.code(404).send(errorBody("CalendarNotFound", "This calendar link is wrong or stopped"));
    return reply.type("text/calendar; charset=utf-8").send(file);
  });
}
