const START = [0xff, 0xd8];
const PICTURE_AND_END = [0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0x33, 0xff, 0xd9];

/** The parts of a JPEG file that the server reads, with one more part when the test needs it. It is not a picture that a browser can show. */
export function jpegWith(part?: { marker: number; text: string }): Buffer {
  const parts = [{ marker: 0xe0, text: "JFIF" }, ...(part ? [part] : [])];
  return Buffer.concat([
    Buffer.from(START),
    ...parts.map(({ marker, text }) => Buffer.concat([Buffer.from([0xff, marker, 0, text.length + 2]), Buffer.from(text)])),
    Buffer.from(PICTURE_AND_END),
  ]);
}
