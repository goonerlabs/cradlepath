import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPictureOnly } from "../src/record/jpeg.ts";
import { jpegWith } from "./jpeg-file.ts";

test("a photo with only a picture is accepted, also with a colour profile", () => {
  checkPictureOnly(jpegWith());
  checkPictureOnly(jpegWith({ marker: 0xe2, text: "ICC_PROFILE" }));
});

test("a photo with a position, an editor record or a comment is refused", () => {
  for (const [marker, text] of [[0xe1, "Exif GPS"], [0xed, "Photoshop"], [0xfe, "a comment"]] as const) {
    assert.throws(() => checkPictureOnly(jpegWith({ marker, text })), /hidden data/, text);
  }
});

test("a file that is not a full JPEG is refused", () => {
  const photo = jpegWith();
  const wrong = [Buffer.alloc(0), Buffer.from("<script>alert(1)</script>"), photo.subarray(0, -4), Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    Buffer.concat([photo.subarray(0, 2), Buffer.from("no marker"), Buffer.from([0xff, 0xd9])])];
  for (const file of wrong) assert.throws(() => checkPictureOnly(file), /not a full JPEG/);
});
