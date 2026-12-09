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

test("a hand gone for a long time and reappearing lower does not fire", () => {
  const det = createSlashDetector();
  const a = path("right", { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.3 }, 60, 0);
  const fired = run(a, det);
  for (let t = end(a); t < end(a) + 600; t += DT) det.update([], t);
  const b = hold("right", { x: 0.5, y: 0.8 }, 300, end(a) + 600);
  assert.deepEqual([...fired, ...run(b, det)], []);
});

// --- cases taken from the real recording: ~15 fps, blur dropouts, pose that turns mid-chop ---

const at15 = (frames) => frames.filter((_, i) => i % 2 === 0); // 30 fps path -> 15 fps

test("a short chop caught in only 3 frames at 15 fps fires", () => {
  const a = at15(path("right", { x: 0.45, y: 0.25 }, { x: 0.4, y: 0.65 }, 140, 0));
  assert.equal(a.length, 3);
  assert.deepEqual(run(a), ["right"]);
});

test("a chop at 15 fps fires", () => {
  const a = at15(path("right", { x: 0.45, y: 0.25 }, { x: 0.35, y: 0.7 }, 220, 0));
  assert.deepEqual(run(a), ["right"]);
});

test("a chop whose middle frames are lost to blur still fires", () => {
  const det = createSlashDetector();
  const a = path("left", { x: 0.55, y: 0.25 }, { x: 0.6, y: 0.32 }, 66, 0); // top of the swing, tracked
  const fired = run(a, det);
  let t = end(a);
  for (; t < end(a) + 130; t += DT) det.update([], t); // hand vanishes while blurred
  const b = path("left", { x: 0.62, y: 0.68 }, { x: 0.62, y: 0.72 }, 66, t); // reappears at the bottom
  assert.deepEqual([...fired, ...run(b, det)], ["left"]);
});

test("a chop that starts upright and turns pinky-down partway fires", () => {
  const a = path("right", { x: 0.45, y: 0.25 }, { x: 0.4, y: 0.7 }, 200, 0);
  a.forEach((f, i) => (f.edge = i < a.length / 2 ? 0.2 : 0.8));
  assert.deepEqual(run(a), ["right"]);
});

test("a diagonal chop (down and outward) fires", () => {
  const a = path("right", { x: 0.5, y: 0.25 }, { x: 0.25, y: 0.65 }, 200, 0);
  assert.deepEqual(run(a), ["right"]);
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

test("a chop fires even when the tracker relabels the hand mid-swing (seen in the recording)", () => {
  const det = createSlashDetector();
  // tracked as "left" at the top beside the face...
  const a = hold("left", { x: 0.62, y: 0.45 }, 200, 0);
  const fired = run(a, det);
  let t = end(a);
  for (; t < end(a) + 200; t += DT) det.update([], t); // lost while blurred
  // ...and comes back at the bottom labelled "right"
  const b = hold("right", { x: 0.55, y: 0.84 }, 200, t);
  assert.equal([...fired, ...run(b, det)].length, 1);
});

test("a resting hand that stays tracked low doesn't steal the other hand's lost chop", () => {
  const det = createSlashDetector();
  const fired = [];
  let t = 0;
  // right hand rests low the whole time and stays tracked; left hand is up, then vanishes for good
  for (; t < 300; t += DT) fired.push(...det.update([{ side: "right", x: 0.3, y: 0.85, edge: 0.9 }, { side: "left", x: 0.7, y: 0.4, edge: 0.9 }], t));
  for (; t < 1200; t += DT) fired.push(...det.update([{ side: "right", x: 0.3, y: 0.85, edge: 0.9 }], t));
  assert.deepEqual(fired, []);
});

test("a hand that drifts sideways without falling isn't matched as a chop", () => {
  const det = createSlashDetector();
  const a = hold("left", { x: 0.3, y: 0.5 }, 200, 0);
  const fired = run(a, det);
  let t = end(a);
  for (; t < end(a) + 200; t += DT) det.update([], t);
  const b = hold("left", { x: 0.7, y: 0.52 }, 200, t);
  assert.deepEqual([...fired, ...run(b, det)], []);
});

test("a chop that's invisible for 400 ms (too blurred to track) still fires on a big enough drop", () => {
  const det = createSlashDetector();
  const a = hold("left", { x: 0.6, y: 0.4 }, 200, 0); // hand across the forehead
  const fired = run(a, det);
  let t = end(a);
  for (; t < end(a) + 400; t += DT) det.update([], t);
  const b = hold("left", { x: 0.45, y: 0.8 }, 150, t); // seen again at the hip
  assert.deepEqual([...fired, ...run(b, det)], ["left"]);
});

test("a small dip across a blind gap doesn't fire", () => {
  const det = createSlashDetector();
  const a = hold("left", { x: 0.6, y: 0.4 }, 200, 0);
  const fired = run(a, det);
  let t = end(a);
  for (; t < end(a) + 300; t += DT) det.update([], t);
  const b = hold("left", { x: 0.6, y: 0.5 }, 150, t);
  assert.deepEqual([...fired, ...run(b, det)], []);
});

test("slowly lowering a hand with one dropped frame doesn't fire", () => {
  const a = path("right", { x: 0.5, y: 0.3 }, { x: 0.5, y: 0.6 }, 700, 0);
  const det = createSlashDetector();
  const fired = [];
  a.forEach((f, i) => fired.push(...det.update(i === 10 ? [] : [{ side: f.side, x: f.x, y: f.y, edge: f.edge }], f.t)));
  assert.deepEqual(fired, []);
});
