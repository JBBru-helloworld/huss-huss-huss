import { test } from "node:test";
import assert from "node:assert/strict";
import { checkName, cleanName, NAME_HINTS } from "../public/src/names.js";

const reason = (n) => checkName(n).reason;

test("tidies spaces and accepts a normal nickname", () => {
  assert.deepEqual(checkName("  Gym   Rat "), { ok: true, name: "Gym Rat" });
  assert.equal(cleanName("\ta  b\n"), "a b");
});

test("rejects empty names", () => {
  assert.equal(reason(""), "empty");
  assert.equal(reason("   "), "empty");
  assert.equal(reason(undefined), "empty");
});

test("rejects names over 16 characters", () => {
  assert.equal(reason("a".repeat(17)), "long");
  assert.equal(checkName("a".repeat(16)).ok, true);
});

test("rejects accents, emoji, markup and SQL characters", () => {
  for (const n of ["José", "🔥", "<b>hi</b>", "'; DROP TABLE scores;--", 'a"b']) assert.equal(reason(n), "chars", n);
});

test("blocks swear words including leetspeak and spacing tricks", () => {
  for (const n of ["sh1t", "S H I T", "5hit_head", "FUCK", "f.u.c.k"]) assert.equal(reason(n), "blocked", n);
});

test("substring matching accepts rare false positives over letting slurs through", () => {
  assert.equal(reason("Scunthorpe"), "blocked");
});

test("refuses reserved names", () => {
  for (const n of ["JBBRU", "j.b.b.r.u", "Admin", "moderator", "huss"]) assert.equal(reason(n), "reserved", n);
});

test("every rejection reason has a user-facing hint", () => {
  for (const r of ["empty", "chars", "long", "blocked", "reserved"]) assert.ok(NAME_HINTS[r]?.length > 0, r);
});

test("ordinary names that merely contain a short rude word still pass", () => {
  for (const n of ["Cucumber", "Arsenal fan", "Peacock", "Grape", "Shoes", "Essex", "Analyst", "Raccoon", "Spicy", "Hancock", "Cocktail",
    "Pakistan", "Lucky Star", "Ricky Smith", "Nicky5", "Skyscraper", "Sheila", "Nazir", "Therapist", "Torpedo", "Crisis", "Louis Isaac",
    "Van Dyke", "Sharpshooter", "Dickson"]) {
    assert.equal(checkName(n).ok, true, n);
  }
});

test("short slurs and abuse are still caught as whole words", () => {
  for (const n of ["kys", "Nazi", "paki", "heil", "pedo bear", "isis", "rapist", "dickhead", "Nazi_4life"]) assert.equal(reason(n), "blocked", n);
});

test("nobody can pass themselves off as the owner", () => {
  for (const n of ["jbbru1", "jbbru fan", "real jbbru", "jbbru_official1", "J B B R U"]) assert.equal(reason(n), "reserved", n);
});
