import { test } from "node:test";
import assert from "node:assert/strict";
import { signTicket, verifyTicket, newRoundId, MIN_ROUND_MS, MAX_ROUND_MS } from "../worker/tickets.js";

const SECRET = "a".repeat(64);
const PLAYER = "3f1c2e4a-9b7d-4c1e-8a2b-1234567890ab";
const START = 1_765_000_000_000;

test("limits match the spec", () => {
  assert.equal(MIN_ROUND_MS, 33000);
  assert.equal(MAX_ROUND_MS, 600000);
});

test("a ticket verifies after a full round", async () => {
  const id = newRoundId();
  const t = await signTicket(SECRET, id, PLAYER, START);
  assert.deepEqual(await verifyTicket(SECRET, t, PLAYER, START + 40000), { ok: true, roundId: id, startedAt: START });
});

test("tampering with any part breaks the signature", async () => {
  const id = newRoundId();
  const t = await signTicket(SECRET, id, PLAYER, START);
  const [r, s, sig] = t.split(".");
  const flip = (str) => str.slice(0, -1) + (str.at(-1) === "A" ? "B" : "A");
  assert.equal((await verifyTicket(SECRET, `${r}.${s}.${flip(sig)}`, PLAYER, START + 40000)).reason, "bad_sig");
  assert.equal((await verifyTicket(SECRET, `${r}.${START - 60000}.${sig}`, PLAYER, START + 40000)).reason, "bad_sig");
  assert.equal((await verifyTicket(SECRET, `${flip(r)}.${s}.${sig}`, PLAYER, START + 40000)).reason, "bad_sig");
  assert.equal((await verifyTicket("b".repeat(64), t, PLAYER, START + 40000)).reason, "bad_sig");
});

test("a ticket can't be used by another player", async () => {
  const t = await signTicket(SECRET, newRoundId(), PLAYER, START);
  const other = "00000000-0000-4000-8000-000000000000";
  assert.equal((await verifyTicket(SECRET, t, other, START + 40000)).reason, "bad_sig");
});

test("too early and too late are refused", async () => {
  const t = await signTicket(SECRET, newRoundId(), PLAYER, START);
  assert.equal((await verifyTicket(SECRET, t, PLAYER, START + 32999)).reason, "too_early");
  assert.equal((await verifyTicket(SECRET, t, PLAYER, START + 600001)).reason, "expired");
});

test("malformed tickets are refused", async () => {
  for (const t of ["abc", "", "a.b.c.d", "a..b", undefined, 42, "x.notanumber.y"]) {
    assert.equal((await verifyTicket(SECRET, t, PLAYER, START)).reason, "malformed", String(t));
  }
});

test("round ids are random 128-bit base64url", () => {
  const a = newRoundId();
  assert.notEqual(a, newRoundId());
  assert.match(a, /^[A-Za-z0-9_-]{22}$/);
});

test("only the exact signature spelling is accepted (no alternative base64 encodings)", async () => {
  const t = await signTicket(SECRET, newRoundId(), PLAYER, START);
  const [r, s, sig] = t.split(".");
  const ALPH = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  // the last character of a 43-char signature carries 2 spare bits: change only those
  const last = ALPH.indexOf(sig.at(-1));
  const variant = sig.slice(0, -1) + ALPH[last ^ 1];
  assert.notEqual(variant, sig);
  assert.equal((await verifyTicket(SECRET, `${r}.${s}.${variant}`, PLAYER, START + 40000)).ok, false);
});
