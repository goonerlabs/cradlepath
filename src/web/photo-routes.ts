import type { FastifyInstance } from "fastify";
import { InvalidInput } from "../invalid-input.ts";
import { addPhoto, listPhotos, MAX_PHOTO_BYTES, readPhoto, removePhoto } from "../record/card-photos.ts";
import type { AppContext } from "./app.ts";
import { accessOf } from "./child-routes.ts";
import type { ChildParams } from "./child-routes.ts";

interface PhotoParams extends ChildParams { photoId: string }

/** A photo is large, so one address can add only this number in an hour. */
const UPLOAD_LIMIT = { max: 40, timeWindow: "1 hour" };

export function addPhotoRoutes(app: FastifyInstance, { pool, now }: AppContext): void {
  app.addContentTypeParser("image/jpeg", { parseAs: "buffer" }, async (_request: unknown, body: Buffer) => body);

  app.get<{ Params: ChildParams }>("/api/children/:childId/photos", async (request) => ({ photos: await listPhotos(pool, accessOf(request)) }));

  app.post<{ Params: ChildParams }>(
    "/api/children/:childId/photos",
    { bodyLimit: MAX_PHOTO_BYTES, config: { rateLimit: UPLOAD_LIMIT } },
    async (request, reply) => {
      if (!Buffer.isBuffer(request.body)) throw new InvalidInput("Send the photo as image/jpeg");
      return reply.code(201).send(await addPhoto(pool, { access: accessOf(request), content: request.body, now: now() }));
    },
  );

  app.get<{ Params: PhotoParams }>("/api/children/:childId/photos/:photoId", async (request, reply) =>
    reply.type("image/jpeg").send(await readPhoto(pool, { access: accessOf(request), photoId: request.params.photoId })));

  app.delete<{ Params: PhotoParams }>("/api/children/:childId/photos/:photoId", async (request, reply) => {
    await removePhoto(pool, { access: accessOf(request), photoId: request.params.photoId });
    return reply.code(204).send();
  });
}
