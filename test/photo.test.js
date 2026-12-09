import { test } from "node:test";
import assert from "node:assert/strict";
import { visibleCrop, hussLabel } from "../public/src/share.js";

test("the photo uses exactly the part of the camera image the window shows", () => {
  // landscape camera in a portrait phone window: cut the sides
  assert.deepEqual(visibleCrop(1280, 720, 358, 448), { sx: 353, sy: 0, sw: 575, sh: 720 });
  // landscape camera in a landscape desktop window of the same shape: everything
  assert.deepEqual(visibleCrop(1280, 720, 1600, 900), { sx: 0, sy: 0, sw: 1280, sh: 720 });
  // portrait camera (phone) in a wider window: cut top and bottom
  assert.deepEqual(visibleCrop(720, 1280, 400, 500), { sx: 0, sy: 190, sw: 720, sh: 900 });
});

test("one huss, many husses", () => {
  assert.equal(hussLabel(1), "1 huss");
  assert.equal(hussLabel(0), "0 husses");
  assert.equal(hussLabel(12), "12 husses");
});
