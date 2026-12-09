import { test } from "node:test";
import assert from "node:assert/strict";
import { isOutsideClick } from "../public/src/dialogs.js";

const rect = { left: 100, top: 200, right: 500, bottom: 700 };

test("a tap inside the card, even on its padding, is not outside", () => {
  assert.equal(isOutsideClick(rect, { clientX: 108, clientY: 450 }), false);
  assert.equal(isOutsideClick(rect, { clientX: 300, clientY: 690 }), false);
});

test("a tap on the dimmed backdrop is outside", () => {
  assert.equal(isOutsideClick(rect, { clientX: 50, clientY: 450 }), true);
  assert.equal(isOutsideClick(rect, { clientX: 300, clientY: 760 }), true);
});

test("taps with no real position (keyboard, native pickers report 0,0) never count as outside", () => {
  assert.equal(isOutsideClick(rect, { clientX: 0, clientY: 0 }), false);
  assert.equal(isOutsideClick(rect, { clientX: 0, clientY: 0, detail: 0 }), false);
});
