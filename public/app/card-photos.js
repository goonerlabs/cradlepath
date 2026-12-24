import { call } from "./api.js";
import { showDate } from "./dates.js";
import { el, form, openDialog } from "./dom.js";

/** @typedef {{ id: string, addedAt: string }} Photo */

/** Large enough to read small writing on a card page, and small enough for a slow connection. */
const LONGEST_SIDE = 2000;
const QUALITY = 0.8;

/** @param {{ path: string, photos: Photo[], reload: () => Promise<void> }} options */
export function photosSection({ path, photos, reload }) {
  const input = el("input", { type: "file", accept: "image/*", required: true, name: "photo" });
  const send = async () => {
    const [file] = input.files ?? [];
    if (!file) return;
    await call("POST", `${path}/photos`, await pictureOnly(file));
    await reload();
  };
  return el("section", {}, el("h2", {}, "Photos of the paper card"),
    el("p", {}, photos.length > 0 ? "Each parent of this child can see them." : "Keep a photo of each page. If the card is lost, the clinic can read the photo."),
    photos.length > 0 && el("ul", { className: "photos" }, ...photos.map((photo, index) => photoItem({ path, photo, number: index + 1, reload }))),
    form({ button: "Add the photo", send },
      el("label", { className: "field" }, "Photo", el("span", { className: "hint" }, "CradlePath removes the place and the time from the file before it leaves your phone."), input)));
}

/** @param {{ path: string, photo: Photo, number: number, reload: () => Promise<void> }} options */
function photoItem({ path, photo, number, reload }) {
  const address = `/api${path}/photos/${photo.id}`;
  const date = showDate(photo.addedAt.slice(0, 10));
  const remove = () => openDialog(`Remove photo ${number}`, (close) => [
    form({ button: "Remove the photo", danger: true, onCancel: close, send: async () => { await call("DELETE", `${path}/photos/${photo.id}`); close(); await reload(); } },
      el("p", {}, "The photo is deleted for each parent, and nobody can undo it.")),
  ]);
  return el("li", {},
    el("a", { href: address, target: "_blank", rel: "noopener" }, el("img", { src: address, alt: `Photo ${number} of the card, added on ${date}. Open it in full size` })),
    el("button", { type: "button", className: "link", onclick: remove, ariaLabel: `Remove photo ${number}` }, "Remove"));
}

/** Draws the photo again, smaller. The new file has only the picture: no position, no time and no phone model. @param {File} file */
async function pictureOnly(file) {
  const picture = await createImageBitmap(file).catch(() => { throw new Error("This phone cannot open the file as a photo. Choose a JPEG or PNG photo."); });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = el("canvas", { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("This browser cannot prepare the photo.");
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("This browser cannot prepare the photo."))), "image/jpeg", QUALITY);
  });
}
