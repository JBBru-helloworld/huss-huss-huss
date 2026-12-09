// Pure slash detection: no DOM, so it runs in Node tests and the browser alike.
// Coordinates are normalized to the frame (0..1), y grows downward.

export const DEFAULTS = {
  windowMs: 300, // how much recent motion a slash may span
  minDrop: 0.15, // fraction of frame height the hand must fall
  minSpeed: 1.2, // frame-heights per second, peak downward speed
  speedSpan: 3, // samples used to smooth speed
  rearmRise: 0.08, // rise needed after a slash before the hand can slash again
  cooldownMs: 350, // ...or this long, provided the hand has stopped falling
  pairWindowMs: 120, // two hands within this window = one huss
};

/** Tracked point for a hand: average of wrist (0) and middle-finger knuckle (9). */
export function trackPoint(points) {
  const a = points[0];
  const b = points[9];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function createSlashDetector(config = {}) {
  const cfg = { ...DEFAULTS, ...config };
  let sensitivity = 1;
  const hands = new Map(); // side -> state
  let lastHussT = -Infinity;

  const newState = () => ({ hist: [], armed: true, fireT: 0, troughY: 0, last: null });

  function peakDownSpeed(hist) {
    let peak = 0;
    const k = cfg.speedSpan;
    for (let i = k; i < hist.length; i++) {
      const dt = hist[i].t - hist[i - k].t;
      if (dt <= 0) continue;
      const v = ((hist[i].y - hist[i - k].y) / dt) * 1000;
      if (v > peak) peak = v;
    }
    return peak;
  }

  function measure(hist) {
    const now = hist[hist.length - 1];
    let top = hist[0];
    for (const s of hist) if (s.y < top.y) top = s;
    return {
      drop: now.y - top.y,
      dx: Math.abs(now.x - top.x),
      speed: peakDownSpeed(hist),
    };
  }

  /**
   * @param {{side: string, x: number, y: number}[]} seen hands visible this frame
   * @param {number} t timestamp in ms
   * @returns {{side: string, x: number, y: number}[]} hands whose slash should play a huss
   */
  function update(seen, t) {
    const present = new Set(seen.map((h) => h.side));
    for (const side of hands.keys()) if (!present.has(side)) hands.delete(side);

    const minDrop = cfg.minDrop / sensitivity;
    const minSpeed = cfg.minSpeed / sensitivity;
    const out = [];

    for (const h of seen) {
      let s = hands.get(h.side);
      if (!s) hands.set(h.side, (s = newState()));
      s.hist.push({ t, x: h.x, y: h.y });
      while (s.hist.length && t - s.hist[0].t > cfg.windowMs) s.hist.shift();

      const m = s.hist.length >= 2 ? measure(s.hist) : { drop: 0, dx: 0, speed: 0 };
      s.last = { ...m, armed: s.armed, minDrop, minSpeed };

      if (!s.armed) {
        s.troughY = Math.max(s.troughY, h.y);
        const risen = s.troughY - h.y >= cfg.rearmRise;
        const settled = t - s.fireT >= cfg.cooldownMs && m.speed < minSpeed * 0.5;
        if (risen || settled) {
          s.armed = true;
          s.hist = [{ t, x: h.x, y: h.y }];
        }
        continue;
      }

      if (s.hist.length > cfg.speedSpan && m.drop >= minDrop && m.speed >= minSpeed && m.drop > m.dx) {
        s.armed = false;
        s.fireT = t;
        s.troughY = h.y;
        s.hist = [{ t, x: h.x, y: h.y }];
        if (t - lastHussT > cfg.pairWindowMs) {
          lastHussT = t;
          out.push({ side: h.side, x: h.x, y: h.y });
        }
      }
    }
    return out;
  }

  return {
    update,
    setSensitivity(k) {
      sensitivity = Math.min(2, Math.max(0.25, k));
    },
    getSensitivity: () => sensitivity,
    /** Live numbers per hand for the debug readout. */
    debug: () => Object.fromEntries([...hands].map(([side, s]) => [side, s.last])),
    reset() {
      hands.clear();
      lastHussT = -Infinity;
    },
  };
}
