import { InvalidInput } from "../invalid-input.ts";

const MARKER = 0xff;
const START = 0xd8;
const END = 0xd9;
const PICTURE_DATA = 0xda;
const COMMENT = 0xfe;
const FIRST_APP = 0xe0;
const LAST_APP = 0xef;
/** JFIF, the colour profile and the Adobe colour type: a browser needs them to show the picture. */
const PICTURE_APPS = new Set([0xe0, 0xe2, 0xee]);

/**
 * Refuses a file that is not a full JPEG, or that has more than the picture in it.
 * A camera writes the position, the time and the phone into the file, and a family does not see that.
 */
export function checkPictureOnly(file: Buffer): void {
  if (file[0] !== MARKER || file[1] !== START || file.at(-2) !== MARKER || file.at(-1) !== END) throw notAPhoto();
  let position = 2;
  while (position + 4 <= file.length) {
    const marker = file[position + 1] ?? 0;
    if (file[position] !== MARKER) throw notAPhoto();
    if (marker === PICTURE_DATA) return;
    const isOtherApp = marker >= FIRST_APP && marker <= LAST_APP && !PICTURE_APPS.has(marker);
    if (isOtherApp || marker === COMMENT) throw new InvalidInput("The photo has hidden data in it, for example the place. Add it on the page of the child, which removes that data");
    position += 2 + file.readUInt16BE(position + 2);
  }
  throw notAPhoto();
}

function notAPhoto(): InvalidInput {
  return new InvalidInput("This file is not a full JPEG photo");
}
