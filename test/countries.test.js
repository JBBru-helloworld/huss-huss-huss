import { test } from "node:test";
import assert from "node:assert/strict";
import { COUNTRIES, checkCountry, flagUrl, countryName } from "../public/src/countries.js";

test("accepts a real country code in any case", () => {
  assert.deepEqual(checkCountry("GB"), { ok: true, country: "gb" });
});

test("no country is fine", () => {
  assert.deepEqual(checkCountry(""), { ok: true, country: null });
  assert.deepEqual(checkCountry(undefined), { ok: true, country: null });
  assert.deepEqual(checkCountry(null), { ok: true, country: null });
});

test("rejects unknown codes and anything path- or markup-like", () => {
  for (const c of ["xx", "../x", "gbr", "<b>", "g b", 12]) assert.deepEqual(checkCountry(c), { ok: false }, String(c));
});

test("flag URLs only for allowlisted codes", () => {
  assert.equal(flagUrl("jp"), "/flags/jp.svg");
  assert.equal(flagUrl("../etc"), null);
  assert.equal(flagUrl("xx"), null);
});

test("the list covers the world's countries as two-letter codes", () => {
  assert.ok(COUNTRIES.length > 190, String(COUNTRIES.length));
  for (const c of COUNTRIES) assert.match(c, /^[a-z]{2}$/);
});

test("country names come from the browser's built-in translations", () => {
  assert.equal(countryName("jp", "en"), "Japan");
});
