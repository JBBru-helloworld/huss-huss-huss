import { test } from "node:test";
import assert from "node:assert/strict";
import { createRound } from "../public/src/round.js";

function clockAt(t0 = 0) {
  let t = t0;
  return { now: () => t, set: (v) => (t = v) };
}

test("counts down 3, 2, 1 then runs", () => {
  const c = clockAt();
  const r = createRound({ now: c.now });
  r.start();
  assert.equal(r.tick().countdown, 3);
  c.set(1000);
  assert.equal(r.tick().countdown, 2);
  c.set(2000);
  assert.equal(r.tick().countdown, 1);
  c.set(3000);
  assert.equal(r.tick().state, "running");
});

test("hisses only count while running", () => {
  const c = clockAt();
  const r = createRound({ now: c.now });
  r.start();
  assert.equal(r.addHuss(), false);
  c.set(3000);
  r.tick();
  r.addHuss();
  r.addHuss();
  assert.equal(r.addHuss(), true);
  assert.equal(r.score, 3);
});

test("ends after 30 seconds and stops counting", () => {
  const c = clockAt();
  const r = createRound({ now: c.now });
  r.start();
  c.set(3000);
  assert.equal(r.tick().secondsLeft, 30);
  c.set(18000);
  assert.equal(r.tick().secondsLeft, 15);
  c.set(33000);
  assert.equal(r.tick().state, "done");
  assert.equal(r.tick().secondsLeft, 0);
  assert.equal(r.addHuss(), false);
});

test("abandoning resets to idle with no score", () => {
  const c = clockAt();
  const r = createRound({ now: c.now });
  r.start();
  c.set(5000);
  r.tick();
  r.addHuss();
  r.abandon();
  assert.equal(r.state, "idle");
  assert.equal(r.score, 0);
});
