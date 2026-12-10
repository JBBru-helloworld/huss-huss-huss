// A small simulator of the real huss pipeline (app.js loop) for tests: hand trajectories feed the
// slash detector, rendered and motion-blurred camera frames feed block flow and the motion
// detector, and both go through the huss gate, exactly as app.js wires them.
import { createSlashDetector } from "../public/src/slash.js";
import { blockFlow, createMotionChop, sameFrame } from "../public/src/motion.js";
import { createHussGate } from "../public/src/gate.js";

export const FW = 128;
export const FH = 72;

/** Seeded PRNG so a failing run can be replayed. */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => k * k * (3 - 2 * k);

/**
 * One hand doing chops. chops: [{start, downMs, upMs, x, top, bottom, blur}] — the hand rises
 * (upMs) to `top` ending at `start`, then falls to `bottom` over downMs. blur: chance per falling
 * frame that the tracker loses the hand.
 */
export function chopHand(side, chops, { restY = 0.8 } = {}) {
  const sorted = [...chops].sort((a, b) => a.start - b.start);
  return {
    side,
    sorted,
    /** {x, y, falling} at time t */
    at(t) {
      let y = restY;
      let x = sorted[0]?.x ?? 0.5;
      let falling = false;
      for (const c of sorted) {
        const upStart = c.start - c.upMs;
        if (t < upStart) break;
        x = c.x;
        if (t < c.start) {
          y = lerp(y, c.top, ease((t - upStart) / c.upMs));
        } else if (t < c.start + c.downMs) {
          const k = (t - c.start) / c.downMs;
          y = lerp(c.top, c.bottom, k * k); // accelerating, like a real chop
          falling = true;
        } else {
          y = c.bottom;
        }
      }
      return { x, y, falling };
    },
  };
}

/** Draw a textured hand+forearm patch centred at (x, y) into g, averaged over sub-positions (blur). */
function drawPatch(acc, w, h, positions, seed) {
  const rw = 14;
  const rh = 22;
  const n = positions.length;
  for (const p of positions) {
    const x0 = Math.round(p.x * w - rw / 2);
    const y0 = Math.round(p.y * h - rh / 2);
    for (let j = 0; j < rh; j++) {
      for (let i = 0; i < rw; i++) {
        const px = x0 + i;
        const py = y0 + j;
        if (px < 0 || px >= w || py < 0 || py >= h) continue;
        const tex = 150 + ((((i + seed) * 73856093) ^ (j * 19349663)) >>> 0) % 90;
        acc[py * w + px] += (tex - 40) / n;
      }
    }
  }
}

/**
 * Run the pipeline. hands: chopHand()s. Returns {husses: [{t, source, x}], fired: {tracker, motion}}.
 * opts: fps, jitterMs, gate (config or a gate-like object), seed, endMs.
 */
export function simulate(hands, opts = {}) {
  // dupFrames: chance a frame repeats the previous one (cameras do this, especially in low light)
  const { fps = 30, jitterMs = 3, seed = 1, endMs, gate: gateOpt, noise = 4, dupFrames = 0.15 } = opts;
  const rand = rng(seed);
  const det = createSlashDetector();
  const motion = createMotionChop();
  const gate = gateOpt && typeof gateOpt.accept === "function" ? gateOpt : createHussGate(gateOpt);
  const last = Math.max(...hands.flatMap((hd) => hd.sorted.map((c) => c.start + c.downMs))) + 800;
  const stop = endMs ?? last;

  const husses = [];
  const fired = { tracker: 0, motion: 0 };
  let recentHands = [];
  let prevGray = null;
  let prevT = 0;
  let prevPos = hands.map((hd) => hd.at(0));
  let shotT = 0; // when the current picture was taken
  const frameMs = 1000 / fps;

  for (let f = 0, t = 0; t < stop; f++) {
    t = f * frameMs + (rand() - 0.5) * 2 * jitterMs;
    const exposure = Math.min(frameMs, 33) * 0.8; // shutter open time, blurs fast motion
    if (prevGray && rand() < dupFrames) {
      // the camera repeats its last picture, byte for byte; app.js skips such frames
      if (sameFrame(prevGray, prevGray.slice())) continue;
    }
    shotT = t;

    const seen = [];
    const gray = new Float32Array(FW * FH).fill(40);
    hands.forEach((hd, hi) => {
      const p = hd.at(shotT);
      const samples = [];
      for (let k = 0; k < 5; k++) samples.push(hd.at(shotT - exposure + (exposure * k) / 4));
      drawPatch(gray, FW, FH, samples, hi * 7);
      const chop = hd.sorted.find((c) => shotT >= c.start && shotT < c.start + c.downMs);
      const lost = p.falling && chop && rand() < (chop.blur ?? 0);
      if (!lost) seen.push({ side: hd.side, x: p.x + (rand() - 0.5) * 0.01, y: p.y + (rand() - 0.5) * 0.01, edge: 0.75 + rand() * 0.2 });
      prevPos[hi] = p;
    });
    const g8 = new Uint8Array(FW * FH);
    for (let i = 0; i < g8.length; i++) g8[i] = Math.max(0, Math.min(255, Math.round(gray[i] + (rand() - 0.5) * noise)));

    gate.frame?.(t);
    const out = det.update(seen, t);
    opts.trace?.({ t, seen, out, debug: det.debug() });
    recentHands = recentHands.filter((h) => t - h.t <= 700).concat(seen.map((h) => ({ x: h.x, y: h.y, t })));
    let motionFired = false;
    if (prevGray) motionFired = motion.update(blockFlow(prevGray, g8, FW, FH), t - prevT, t, recentHands);
    prevGray = g8;
    prevT = t;

    if (out.length) {
      fired.tracker++;
      if (gate.accept(t, "tracker", out[0].x, out[0].onset)) husses.push({ t, source: "tracker", x: out[0].x });
    } else if (motionFired) {
      fired.motion++;
      const m = motion.debug();
      if (gate.accept(t, "motion", m.cx, m.onset)) husses.push({ t, source: "motion", x: m.cx });
    }
  }
  return { husses, fired };
}

/** A gate that only enforces a fixed gap, like the old MIN_HUSS_GAP_MS rule. */
export function gapOnlyGate(ms) {
  let lastT = -Infinity;
  return {
    accept(t) {
      if (t - lastT < ms) return false;
      lastT = t;
      return true;
    },
  };
}
