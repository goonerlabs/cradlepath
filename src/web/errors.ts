import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { LinkNotFound } from "../account/email-link.ts";
import { ATTEMPT_WINDOW_MINUTES, EmailInUse, TooManyAttempts, WrongSignIn } from "../account/sign-in.ts";
import { InvalidInput } from "../invalid-input.ts";
import { ChildNotFound } from "../record/child-records.ts";
import { PhotoNotFound } from "../record/card-photos.ts";
import { InvitationNotFound } from "../record/family.ts";

export class NotSignedIn extends Error {
  constructor() {
    super("Sign in first");
    this.name = "NotSignedIn";
  }
}

export class OtherWebsite extends Error {
  constructor() {
    super("This request came from another website");
    this.name = "OtherWebsite";
  }
}

export class EmailOff extends Error {
  constructor() {
    super("CradlePath cannot send emails now");
    this.name = "EmailOff";
  }
}

const STATUS_BY_ERROR = new Map<unknown, number>([
  [InvalidInput, 400],
  [NotSignedIn, 401],
  [WrongSignIn, 401],
  [OtherWebsite, 403],
  [ChildNotFound, 404],
  [InvitationNotFound, 404],
  [LinkNotFound, 404],
  [PhotoNotFound, 404],
  [EmailInUse, 409],
  [TooManyAttempts, 429],
  [EmailOff, 503],
]);

export function sendError(error: FastifyError, request: FastifyRequest, reply: FastifyReply): FastifyReply {
  const ownStatus = STATUS_BY_ERROR.get(error.constructor);
  if (error instanceof TooManyAttempts) reply.header("retry-after", ATTEMPT_WINDOW_MINUTES * 60);
  if (ownStatus) return reply.code(ownStatus).send(errorBody(error.name, error.message));

  // Fastify gives a status below 500 to a request that it refuses, for example for a wrong body.
  const status = error.statusCode ?? 500;
  if (status >= 400 && status < 500) return reply.code(status).send(errorBody("RequestRefused", error.message));

  // Not the full error: a database error can contain the values of the row, and that is private data.
  request.log.error({ errorName: error.name, code: error.code, stack: error.stack }, "request failed");
  return reply.code(500).send(errorBody("ServerError", "Something went wrong. Try again later."));
}

export function errorBody(code: string, message: string): { error: { code: string; message: string } } {
  return { error: { code, message } };
}
