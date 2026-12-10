import { test } from "node:test";
import assert from "node:assert/strict";
import { createHussGate, maxRoundScore, GATE_DEFAULTS } from "../public/src/gate.js";
import { createSlashDetector } from "../public/src/slash.js";
import { createMotionChop } from "../public/src/motion.js";
import { simulate, chopHand, rng } from "./sim.js";

// ---- the gate on its own ----

test("the other detector catching the same chop a few frames later is not a second huss", () => {
  const g = createHussGate();
  assert.equal(g.accept(1000, "motion", 0.5), true);
  assert.equal(g.accept(1180, "tracker", 0.52), false);
  const h = createHussGate();
  assert.equal(h.accept(1000, "tracker", 0.5), true);
  assert.equal(h.accept(1130, "motion", 0.48), false);
});

test("one detector firing twice in a chop (the camera repeated a frame) is one huss", () => {
  const g = createHussGate();
  assert.equal(g.accept(1000, "motion", 0.64), true);
  assert.equal(g.accept(1133, "motion", 0.645), false);
  assert.equal(g.accept(1233, "motion", 0.643), false);
  assert.equal(g.accept(1300, "motion", 0.64), true); // a new chop by the same arm
});

test("the other arm chopping 150 ms later counts, whichever detector sees it", () => {
  const g = createHussGate();
  assert.equal(g.accept(1000, "tracker", 0.33), true);
  assert.equal(g.accept(1150, "motion", 0.67), true);
  assert.equal(g.accept(1300, "tracker", 0.33), true);
});

test("nothing counts within 120 ms of a huss, even from the other arm", () => {
  const g = createHussGate();
  assert.equal(g.accept(1000, "tracker", 0.3), true);
  assert.equal(g.accept(1100, "tracker", 0.7), false);
  assert.equal(g.accept(1120, "tracker", 0.7), true);
});

test("both hands chopping together, the second seen 160 ms later, is one huss: their falls began together", () => {
  const g = createHussGate();
  assert.equal(g.accept(1000, "motion", 0.35, 960), true);
  assert.equal(g.accept(1160, "tracker", 0.65, 990), false);
  assert.equal(g.why(), "both hands");
});

test("a chop reported late, whose fall began before the last huss, is the chop already counted", () => {
  const g = createHussGate();
  assert.equal(g.accept(1000, "motion", 0.35, 960), true);
  assert.equal(g.accept(1300, "tracker", 0.36, 800), false);
  assert.equal(g.why(), "seen late");
});

test("alternating hands 180 ms apart all count, even at 15 fps", () => {
  const g = createHussGate();
  for (let t = 0; t <= 2000; t += 1000 / 15) g.frame(t);
  let n = 0;
  for (let i = 0; i < 10; i++) if (g.accept(3000 + i * 180 + 60, i % 2 ? "tracker" : "motion", i % 2 ? 0.67 : 0.33, 3000 + i * 180)) n++;
  assert.equal(n, 10);
});

test("the max round score is 250 and the server accepts it", async () => {
  assert.equal(maxRoundScore(30000, GATE_DEFAULTS), 250);
  const src = await import("node:fs").then((fs) => fs.readFileSync(new URL("../worker/index.js", import.meta.url), "utf8"));
  assert.match(src, /const MAX_SCORE = 250;/);
  // and the gate really can't pass more: a huss attempt every ms for 30 s
  const g = createHussGate();
  let n = 0;
  for (let t = 0; t < 30000; t++) if (g.accept(t, n % 2 ? "tracker" : "motion", n % 2 ? 0.2 : 0.8)) n++;
  assert.equal(n, 250);
});

// ---- detector fixes the old 200 ms gap used to hide ----

test("a hand that covers more than matchDist between two frames, still visible, is the same hand (one huss)", () => {
  const det = createSlashDetector();
  const ys = [0.24, 0.24, 0.24, 0.38, 0.69, 0.85, 0.85, 0.85, 0.85];
  const fired = [];
  ys.forEach((y, i) => fired.push(...det.update([{ side: "right", x: 0.5, y, edge: 0.85 }], i * 67)));
  assert.equal(fired.length, 1);
});

test("motion doesn't fire beside a hand the tracker sees being raised", () => {
  const m = createMotionChop();
  const blocks = Array.from({ length: 8 }, (_, i) => ({ x: 0.48 + (i % 4) * 0.02, y: 0.5 + Math.floor(i / 4) * 0.05, vx: 0, vy: 0.1, strength: 20 }));
  const hands = [
    { x: 0.5, y: 0.6, t: 0 },
    { x: 0.5, y: 0.4, t: 67 }, // rose 0.2 since the last frame
  ];
  assert.equal(m.update(blocks, 67, 67, hands), false);
  // the same burst beside a hand that's still up top is a chop
  const still = [
    { x: 0.5, y: 0.3, t: 0 },
    { x: 0.5, y: 0.3, t: 67 },
  ];
  assert.equal(createMotionChop().update(blocks, 67, 67, still), true);
});

// ---- the whole pipeline: rendered frames → block flow + tracker → gate ----

const FPS = [15, 24, 30, 60];

function randomChop(r) {
  return { start: 500, upMs: 200 + r() * 250, downMs: 90 + r() * 180, x: 0.25 + r() * 0.5, top: 0.2 + r() * 0.15, bottom: 0.65 + r() * 0.2, blur: r() * 0.9 };
}

for (const fps of FPS) {
  test(`${fps} fps: 60 random single chops, never two husses for one chop`, () => {
    const r = rng(fps * 7919);
    let doubles = 0;
    let misses = 0;
    for (let i = 0; i < 60; i++) {
      const { husses } = simulate([chopHand(r() < 0.5 ? "left" : "right", [randomChop(r)])], { fps, seed: i + 1 });
      if (husses.length > 1) doubles++;
      if (husses.length === 0) misses++;
    }
    assert.equal(doubles, 0);
    assert.ok(misses <= 3, `${misses} missed`); // a blurred chop at a low frame rate can be invisible to both detectors
  });
}

/** Two hands alternating: each chop `period` ms after the last, hands at lx / rx. */
function alternating(period, n, lx, rx, r) {
  const L = [];
  const R = [];
  for (let i = 0; i < n; i++) {
    const down = Math.min(period * 0.8, 90 + r() * 60);
    const c = { start: 500 + i * period, downMs: down, upMs: Math.max(60, 2 * period - down - 20), top: 0.22 + r() * 0.08, bottom: 0.72 + r() * 0.08, blur: r() * 0.7 };
    (i % 2 ? R : L).push({ ...c, x: i % 2 ? rx : lx });
  }
  return [chopHand("left", L), chopHand("right", R)];
}

function countRuns(make, fps, runs) {
  let n = 0;
  for (let s = 1; s <= runs; s++) n += simulate(make(rng(s * 31 + fps)), { fps, seed: s }).husses.length;
  return n;
}

for (const fps of [30, 60]) {
  test(`${fps} fps: fast alternating hands (5.5 chops/s) count, and never over-count`, () => {
    const n = countRuns((r) => alternating(180, 12, 0.33, 0.67, r), fps, 4);
    assert.ok(n <= 48, `${n} husses for 48 chops`);
    assert.ok(n >= (fps >= 60 ? 44 : 38), `only ${n} of 48 counted`); // the old 200 ms gap counted ~28-30
  });

  test(`${fps} fps: one hand chopping every 300 ms counts every chop, once`, () => {
    const make = (r) => [
      chopHand(
        "right",
        Array.from({ length: 12 }, (_, i) => {
          const down = 90 + r() * 45;
          return { start: 500 + i * 300, downMs: down, upMs: 300 - down - 10, x: 0.5, top: 0.22, bottom: 0.75, blur: r() * 0.7 };
        }),
      ),
    ];
    const n = countRuns(make, fps, 4);
    assert.ok(n <= 48, `${n} husses for 48 chops`);
    assert.ok(n >= 44, `only ${n} of 48 counted`);
  });
}

for (const fps of FPS) {
  test(`${fps} fps: both hands chopping together is one huss, not two`, () => {
    const make = (r) => {
      const L = [];
      const R = [];
      for (let i = 0; i < 10; i++) {
        const down = 100 + r() * 60;
        const off = r() * 40;
        L.push({ start: 500 + i * 500, downMs: down, upMs: 500 - down - 50, x: 0.35, top: 0.25, bottom: 0.75, blur: r() * 0.7 });
        R.push({ start: 500 + i * 500 + off, downMs: down, upMs: 500 - down - 50 - off, x: 0.65, top: 0.25, bottom: 0.75, blur: r() * 0.7 });
      }
      return [chopHand("left", L), chopHand("right", R)];
    };
    const n = countRuns(make, fps, 4);
    assert.ok(n <= 40, `${n} husses for 40 two-handed chops`);
    assert.ok(n >= 36, `only ${n} of 40 counted`);
  });

  test(`${fps} fps: raising the arm fast (no chop) never husses`, () => {
    for (const upMs of [150, 200, 300]) {
      for (let s = 1; s <= 6; s++) {
        const hd = chopHand("right", [{ start: 600, upMs, downMs: 1, x: 0.5, top: 0.25, bottom: 0.25, blur: 0 }]);
        assert.equal(simulate([hd], { fps, seed: s, endMs: 1200 }).husses.length, 0, `rise ${upMs} ms, seed ${s}`);
      }
    }
  });
}
