import { test } from "node:test";
import assert from "node:assert/strict";
import { blockFlow, createMotionChop } from "../public/src/motion.js";

const W = 128;
const H = 72;

/** Gray frame with a textured bright rectangle at (x, y) px, on a flat background. */
function frame(x, y, rw = 16, rh = 24) {
  const g = new Uint8Array(W * H).fill(40);
  for (let j = 0; j < rh; j++) {
    for (let i = 0; i < rw; i++) {
      const px = x + i;
      const py = y + j;
      if (px >= 0 && px < W && py >= 0 && py < H) g[py * W + px] = 140 + (((i * 73856093) ^ (j * 19349663)) >>> 0) % 100;
    }
  }
  return g;
}

test("blockFlow sees a downward-moving patch as downward motion", () => {
  const blocks = blockFlow(frame(56, 10), frame(56, 16), W, H);
  const moving = blocks.filter((b) => b.strength > 0);
  assert.ok(moving.length >= 2, "some blocks should move");
  for (const b of moving) assert.ok(b.vy > 0 && Math.abs(b.vy * H - 6) <= 1, `vy ${b.vy * H}px`);
});

test("blockFlow reports nothing for a still scene", () => {
  const blocks = blockFlow(frame(56, 10), frame(56, 10), W, H);
  assert.equal(blocks.filter((b) => b.strength > 0).length, 0);
});

// ---- chop events from flow ----

const DT = 1000 / 30;
/** A burst of downward flow blocks centred at (cx, cy), moving vyPerFrame (frame heights). */
function burst(cx, cy, vyPerFrame, n = 8, vxPerFrame = 0) {
  return Array.from({ length: n }, (_, i) => ({
    x: cx + ((i % 4) - 1.5) * 0.06,
    y: cy + (Math.floor(i / 4) - 0.5) * 0.1,
    vx: vxPerFrame,
    vy: vyPerFrame,
    strength: 20,
  }));
}
const handUp = (x, t) => [{ x, y: 0.4, t }];

test("a downward burst just below a raised hand fires once", () => {
  const m = createMotionChop();
  const fired = [];
  for (let i = 0; i < 6; i++) {
    const t = i * DT;
    fired.push(m.update(burst(0.55, 0.5 + i * 0.05, 0.06), DT, t, handUp(0.55, 0)));
  }
  for (let i = 6; i < 12; i++) fired.push(m.update([], DT, i * DT, handUp(0.55, 0)));
  assert.equal(fired.filter(Boolean).length, 1);
});

test("an upward burst (raising the arm) doesn't fire", () => {
  const m = createMotionChop();
  let n = 0;
  for (let i = 0; i < 6; i++) if (m.update(burst(0.55, 0.6 - i * 0.05, -0.06), DT, i * DT, handUp(0.55, 0))) n++;
  assert.equal(n, 0);
});

test("a downward burst with no hand seen up high doesn't fire", () => {
  const m = createMotionChop();
  let n = 0;
  for (let i = 0; i < 6; i++) if (m.update(burst(0.5, 0.6, 0.06), DT, i * DT, [])) n++;
  // a hand seen, but low (resting), doesn't count either
  for (let i = 6; i < 12; i++) if (m.update(burst(0.5, 0.6, 0.06), DT, i * DT, [{ x: 0.5, y: 0.85, t: i * DT }])) n++;
  assert.equal(n, 0);
});

test("slow downward drift doesn't fire", () => {
  const m = createMotionChop();
  let n = 0;
  for (let i = 0; i < 10; i++) if (m.update(burst(0.5, 0.5, 0.01), DT, i * DT, handUp(0.5, 0))) n++;
  assert.equal(n, 0);
});

test("a couple of noisy blocks don't fire", () => {
  const m = createMotionChop();
  let n = 0;
  for (let i = 0; i < 6; i++) if (m.update(burst(0.5, 0.5, 0.06, 2), DT, i * DT, handUp(0.5, 0))) n++;
  assert.equal(n, 0);
});

test("alternating hands: bursts on opposite sides back-to-back fire twice", () => {
  const m = createMotionChop();
  let n = 0;
  const hands = (t) => [{ x: 0.35, y: 0.4, t }, { x: 0.7, y: 0.4, t }];
  for (let i = 0; i < 5; i++) if (m.update(burst(0.4, 0.5 + i * 0.05, 0.06), DT, i * DT, hands(0))) n++;
  for (let i = 5; i < 10; i++) if (m.update(burst(0.68, 0.5 + (i - 5) * 0.05, 0.06), DT, i * DT, hands(0))) n++;
  assert.equal(n, 2);
});

test("works at 15 fps (bigger jumps per frame)", () => {
  const m = createMotionChop();
  let n = 0;
  for (let i = 0; i < 3; i++) if (m.update(burst(0.5, 0.5 + i * 0.1, 0.12), 2 * DT, i * 2 * DT, handUp(0.5, 0))) n++;
  assert.equal(n, 1);
});
