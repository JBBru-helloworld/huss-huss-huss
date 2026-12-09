// Motion sensing for chops the hand tracker can't see: a fast chop is a blur, and blur is motion.
// Pure functions (no DOM) so they run in Node tests and the browser alike.

/**
 * Coarse block-matching optical flow between two grayscale frames.
 * @returns {{x:number,y:number,vx:number,vy:number,strength:number}[]} one entry per block;
 *   x,y block centre and vx,vy displacement this frame, all in frame units (0..1); strength 0 = no motion.
 */
export function blockFlow(prev, cur, w, h, { block = 8, search = 12, noise = 6 } = {}) {
  const out = [];
  const px = block * block;
  const sad = (bx, by, dx, dy, limit) => {
    let s = 0;
    for (let j = 0; j < block; j++) {
      const pr = (by + j) * w + bx;
      const cr = (by + j + dy) * w + bx + dx;
      for (let i = 0; i < block; i++) {
        const d = prev[pr + i] - cur[cr + i];
        s += d < 0 ? -d : d;
      }
      if (s >= limit) return s;
    }
    return s;
  };

  for (let by = 0; by + block <= h; by += block) {
    for (let bx = 0; bx + block <= w; bx += block) {
      const zero = sad(bx, by, 0, 0, Infinity);
      const entry = { x: (bx + block / 2) / w, y: (by + block / 2) / h, vx: 0, vy: 0, strength: 0 };
      out.push(entry);
      if (zero < noise * px) continue; // nothing changed here

      const inBounds = (dx, dy) => bx + dx >= 0 && by + dy >= 0 && bx + dx + block <= w && by + dy + block <= h;
      let best = zero;
      let bdx = 0;
      let bdy = 0;
      const consider = (dx, dy) => {
        if ((dx === 0 && dy === 0) || !inBounds(dx, dy)) return;
        const s = sad(bx, by, dx, dy, best + 1);
        // prefer the smaller displacement on ties, so flat or repeating texture doesn't invent motion
        if (s < best || (s === best && dx * dx + dy * dy < bdx * bdx + bdy * bdy)) {
          best = s;
          bdx = dx;
          bdy = dy;
        }
      };
      for (let dy = -search; dy <= search; dy += 2) for (let dx = -search; dx <= search; dx += 2) consider(dx, dy);
      const cx = bdx;
      const cy = bdy;
      for (let dy = cy - 1; dy <= cy + 1; dy++) for (let dx = cx - 1; dx <= cx + 1; dx++) consider(dx, dy);

      if (best < zero * 0.6) {
        entry.vx = bdx / w;
        entry.vy = bdy / h;
        entry.strength = (zero - best) / px;
      }
    }
  }
  return out;
}

export const MOTION_DEFAULTS = {
  minFlowSpeed: 1.0, // frame heights per second, downward, for a block to count
  minBlocks: 4, // blocks moving down together = an arm, not noise
  diagRatio: 0.5, // vy must be at least this × |vx| (diagonal chops allowed, sideways swipes not)
  handMemoryMs: 700, // a hand seen this recently can be the one chopping
  topZone: 0.65, // ...and it must have been up high (chops start above the shoulders)
  reachX: 0.35, // the burst must be roughly under/beside that hand
  rearmMs: 350, // one burst = one chop
  newArmJump: 0.25, // a burst that jumps this far sideways is the other arm: a new chop
};

/** Turns per-frame flow into chop events. update() returns true on the frame a chop starts. */
export function createMotionChop(config = {}) {
  const cfg = { ...MOTION_DEFAULTS, ...config };
  let sensitivity = 1;
  let armed = true;
  let fireT = -Infinity;
  let lastCx = null;
  let last = null;

  function update(blocks, dtMs, t, hands) {
    const minV = (cfg.minFlowSpeed / sensitivity) * (dtMs / 1000); // per-frame displacement
    const down = blocks.filter((b) => b.strength > 0 && b.vy >= minV && b.vy >= cfg.diagRatio * Math.abs(b.vx));
    last = { blocks: down.length, minBlocks: cfg.minBlocks, armed };
    if (down.length < cfg.minBlocks) {
      armed = true;
      lastCx = null;
      return false;
    }
    let sw = 0, cx = 0, cy = 0;
    for (const b of down) {
      sw += b.strength;
      cx += b.x * b.strength;
      cy += b.y * b.strength;
    }
    cx /= sw;
    cy /= sw;
    const jump = lastCx !== null && Math.abs(cx - lastCx) >= cfg.newArmJump;
    lastCx = cx;

    const fromHand = hands.some(
      (h) => t - h.t <= cfg.handMemoryMs && h.y <= cfg.topZone && Math.abs(cx - h.x) <= cfg.reachX && cy >= h.y - 0.1,
    );
    last = { ...last, cx, cy, fromHand };
    if (!fromHand) return false;

    if (armed || jump || t - fireT >= cfg.rearmMs) {
      armed = false;
      fireT = t;
      return true;
    }
    return false;
  }

  return {
    update,
    setSensitivity(k) {
      sensitivity = Math.min(2, Math.max(0.25, k));
    },
    debug: () => last,
    /** Per-frame downward displacement a block needs, for the debug drawing. */
    minPerFrame: (dtMs) => (cfg.minFlowSpeed / sensitivity) * (dtMs / 1000),
    reset() {
      armed = true;
      fireT = -Infinity;
      lastCx = null;
    },
  };
}
