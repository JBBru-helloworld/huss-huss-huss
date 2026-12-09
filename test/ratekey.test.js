import { test } from "node:test";
import assert from "node:assert/strict";
import { rateKeySource } from "../worker/ratekey.js";

test("IPv6 clients are limited per /64, so rotating addresses inside one network doesn't help", () => {
  const a = rateKeySource("2001:db8:abcd:12:1:2:3:4");
  assert.equal(a, rateKeySource("2001:db8:abcd:12:ffff:0:0:99"));
  assert.equal(a, rateKeySource("2001:0db8:abcd:0012::7"));
  assert.notEqual(a, rateKeySource("2001:db8:abcd:13::1"));
});

test("compressed IPv6 forms expand correctly", () => {
  assert.equal(rateKeySource("2001:db8::1"), rateKeySource("2001:db8:0:0:5::"));
  assert.equal(rateKeySource("::1"), "0:0:0:0::/64");
});

test("IPv4 is used as-is, and a missing IP falls back to one shared bucket", () => {
  assert.equal(rateKeySource("203.0.113.9"), "203.0.113.9");
  assert.equal(rateKeySource(null), "local");
});
