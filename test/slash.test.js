import { test } from "node:test";
import assert from "node:assert/strict";
import { createSlashDetector, trackPoint, edgeScore } from "../public/src/slash.js";

const FPS = 30;
const DT = 1000 / FPS;

/** Linear path for one hand: from {x,y} to {x,y} over ms, sampled at FPS. edge 0.9 = chop pose. */
function path(side, from, to, ms, t0 = 0, edge = 0.9) {
  const n = Math.max(1, Math.round(ms / DT));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    out.push({ t: t0 + i * DT, side, edge, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
  }
  return out;
}

const hold = (side, at, ms, t0) => path(side, at, at, ms, t0);

/** Feed frames (grouped by time) into a detector; return fired sides in order. */
function run(frames, det = createSlashDetector()) {
  const byT = new Map();
  for (const f of frames) {
    const key = Math.round(f.t);
    if (!byT.has(key)) byT.set(key, []);
    byT.get(key).push({ side: f.side, x: f.x, y: f.y, edge: f.edge });
  }
  const fired = [];
  for (const t of [...byT.keys()].sort((a, b) => a - b)) {
    for (const f of det.update(byT.get(t), t)) fired.push(f.side);
  }
  return fired;
}

const end = (frames) => frames[frames.length - 1].t + DT;

test("a fast downward slash fires exactly once", () => {
  const a = hold("right", { x: 0.6, y: 0.25 }, 200, 0);
  const b = path("right", { x: 0.6, y: 0.25 }, { x: 0.62, y: 0.7 }, 200, end(a));
  const c = hold("right", { x: 0.62, y: 0.7 }, 500, end(b));
  assert.deepEqual(run([...a, ...b, ...c]), ["right"]);
});

test("a fast palm-down slap does not fire (not a chop)", () => {
  const a = path("right", { x: 0.6, y: 0.25 }, { x: 0.62, y: 0.7 }, 200, 0, 0.05);
  assert.deepEqual(run(a), []);
});

test("a fast slash with a fist-like, sideways hand does not fire", () => {
  const a = path("left", { x: 0.4, y: 0.2 }, { x: 0.4, y: 0.7 }, 170, 0, 0.2);
  assert.deepEqual(run(a), []);
});

test("a chop still fires if a blurry frame or two loses the pose", () => {
  const a = path("right", { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.7 }, 200, 0);
  a[3].edge = 0.1;
  a[4].edge = 0.0;
  assert.deepEqual(run(a), ["right"]);
});

test("a slow drop does not fire", () => {
  const a = path("left", { x: 0.3, y: 0.2 }, { x: 0.3, y: 0.8 }, 1500, 0);
  assert.deepEqual(run(a), []);
});

test("a sideways wave does not fire", () => {
  let frames = [];
  let t = 0;
  for (let i = 0; i < 4; i++) {
    const p = path("right", { x: 0.3, y: 0.4 }, { x: 0.8, y: 0.5 }, 200, t);
    t = end(p);
    const q = path("right", { x: 0.8, y: 0.5 }, { x: 0.3, y: 0.4 }, 200, t);
    t = end(q);
    frames = frames.concat(p, q);
  }
  assert.deepEqual(run(frames), []);
});

test("an upward move does not fire", () => {
  const a = path("left", { x: 0.4, y: 0.8 }, { x: 0.4, y: 0.2 }, 200, 0);
  assert.deepEqual(run(a), []);
});

test("one long continued slash fires once", () => {
  // Fast down, brief hold, then keeps going down fast again without rising.
  const a = path("right", { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.45 }, 180, 0);
  const b = hold("right", { x: 0.5, y: 0.45 }, 60, end(a));
  const c = path("right", { x: 0.5, y: 0.45 }, { x: 0.5, y: 0.9 }, 180, end(b));
  assert.deepEqual(run([...a, ...b, ...c]), ["right"]);
});

test("repeated slashes with the hand coming back up each fire", () => {
  let frames = [];
  let t = 0;
  for (let i = 0; i < 3; i++) {
    const down = path("right", { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.7 }, 170, t);
    t = end(down);
    const up = path("right", { x: 0.5, y: 0.7 }, { x: 0.5, y: 0.2 }, 300, t);
    t = end(up);
    frames = frames.concat(down, up);
  }
  assert.deepEqual(run(frames), ["right", "right", "right"]);
});

test("alternating left and right slashes fire twice", () => {
  const l = path("left", { x: 0.3, y: 0.2 }, { x: 0.3, y: 0.7 }, 170, 0);
  const lHold = hold("left", { x: 0.3, y: 0.7 }, 600, end(l));
  const rHold = hold("right", { x: 0.7, y: 0.2 }, 300, 0);
  const r = path("right", { x: 0.7, y: 0.2 }, { x: 0.7, y: 0.7 }, 170, end(rHold));
  assert.deepEqual(run([...l, ...lHold, ...rHold, ...r]), ["left", "right"]);
});

test("both hands slashing together count as one", () => {
  const l = path("left", { x: 0.3, y: 0.2 }, { x: 0.3, y: 0.7 }, 170, 0);
  const r = path("right", { x: 0.7, y: 0.2 }, { x: 0.7, y: 0.7 }, 170, 0);
  assert.equal(run([...l, ...r]).length, 1);
});

test("a hand lost mid-slash and reappearing lower does not fire", () => {
  const a = path("right", { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.3 }, 60, 0);
  // gap: hand missing for 200ms (no frames for "right"), then reappears low and still
  const det = createSlashDetector();
  const fired = run(a, det);
  for (let t = end(a); t < end(a) + 200; t += DT) det.update([], t);
  const b = hold("right", { x: 0.5, y: 0.8 }, 300, end(a) + 200);
  assert.deepEqual([...fired, ...run(b, det)], []);
});

test("higher sensitivity catches a smaller slash", () => {
  const small = () => path("right", { x: 0.5, y: 0.3 }, { x: 0.5, y: 0.42 }, 100, 0);
  assert.deepEqual(run(small()), []);
  const det = createSlashDetector();
  det.setSensitivity(1.5);
  assert.deepEqual(run(small(), det), ["right"]);
});

test("trackPoint averages wrist and middle knuckle", () => {
  const pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  pts[0] = { x: 0.2, y: 0.6 };
  pts[9] = { x: 0.4, y: 0.4 };
  const p = trackPoint(pts);
  assert.ok(Math.abs(p.x - 0.3) < 1e-9 && Math.abs(p.y - 0.5) < 1e-9);
});

test("edgeScore: pinky knuckle below index knuckle reads as a chop", () => {
  const pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  // chop: index knuckle above pinky knuckle
  pts[5] = { x: 0, y: -0.02, z: 0 };
  pts[17] = { x: 0.005, y: 0.03, z: 0.01 };
  assert.ok(edgeScore(pts) > 0.8);
  // palm down: knuckles side by side
  pts[5] = { x: -0.03, y: 0, z: 0 };
  pts[17] = { x: 0.03, y: 0.002, z: 0.005 };
  assert.ok(Math.abs(edgeScore(pts)) < 0.2);
  // upside down (thumb edge leading) is negative
  pts[5] = { x: 0, y: 0.03, z: 0 };
  pts[17] = { x: 0, y: -0.02, z: 0 };
  assert.ok(edgeScore(pts) < -0.8);
});
