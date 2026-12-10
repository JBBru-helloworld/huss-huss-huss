// Pure slash detection: no DOM, so it runs in Node tests and the browser alike.
// Coordinates are normalized to the frame (0..1), y grows downward.

export const DEFAULTS = {
  windowMs: 800, // how much recent motion a slash may span (room for ~15 fps and a blurred gap)
  minDrop: 0.15, // fraction of frame height the hand must fall
  minSpeed: 1.2, // frame-heights per second, peak downward speed
  speedSpan: 3, // samples used to smooth speed
  rearmRise: 0.08, // rise needed after a slash before the hand can slash again
  cooldownMs: 350, // ...or this long, provided the hand has stopped falling
  pairWindowMs: 120, // two hands within this window = one huss
  minEdge: 0.5, // chop pose threshold: pinky edge must lead (see edgeScore)
  minChopShare: 0.3, // share of the slash's frames that must be in chop pose (the hand turns mid-swing)
  lostGraceMs: 600, // a hand missing this briefly (motion blur) keeps its slash in progress
  matchDist: 0.2, // frame-to-frame distance for "same hand"
  minFallMatch: 0.05, // a lost hand that reappears at least this much lower is the same hand, chopping
  risingTol: 0.02, // a hand this much higher than last frame is rising: no huss on that frame
  blurDropFactor: 1.5, // a hand that vanished (too fast to track) and reappeared needs minDrop × this, no speed check
};

/** Tracked point for a hand: average of wrist (0) and middle-finger knuckle (9). */
export function trackPoint(points) {
  const a = points[0];
  const b = points[9];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * How much the hand is in a karate-chop pose with the pinky edge leading downward, from -1 to 1.
 * It's the downward share of the index-knuckle (5) → pinky-knuckle (17) direction, in 3D:
 * ~1 for a chop (pinky edge at the bottom), ~0 for a palm-down slap, a wave or a fist seen flat,
 * and negative when the thumb side leads. Works on world landmarks (metres) or image landmarks.
 */
export function edgeScore(points) {
  const a = points[5];
  const b = points[17];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = (b.z ?? 0) - (a.z ?? 0);
  const len = Math.hypot(dx, dy, dz);
  return len > 0 ? dy / len : 0;
}

export function createSlashDetector(config = {}) {
  const cfg = { ...DEFAULTS, ...config };
  let sensitivity = 1;
  // Hands are followed by position, not by MediaPipe's left/right label: during a fast chop the
  // tracker loses the blurred hand and often relabels it when it reappears lower down.
  let tracks = [];
  let nextId = 1;
  let prevT = -Infinity;
  let lastHussT = -Infinity;

  const newTrack = () => ({ id: nextId++, hist: [], armed: true, fireT: 0, troughY: 0, lastT: 0, x: 0, y: 0, side: "", last: null });

  /** Peak downward speed over spans of 1..speedSpan samples (span 1 catches a jump across a blurred gap). */
  function peakDownSpeed(hist) {
    let peak = 0;
    for (let k = 1; k <= cfg.speedSpan; k++) {
      for (let i = k; i < hist.length; i++) {
        const dt = hist[i].t - hist[i - k].t;
        if (dt <= 0) continue;
        const v = ((hist[i].y - hist[i - k].y) / dt) * 1000;
        if (v > peak) peak = v;
      }
    }
    return peak;
  }

  function measure(hist) {
    const now = hist[hist.length - 1];
    let top = hist[0];
    for (const s of hist) if (s.y < top.y) top = s;
    let chopFrames = 0;
    for (const s of hist) if (s.edge >= cfg.minEdge) chopFrames++;
    // when this fall began: walk back to the top of this move (stopping where the hand was clearly
    // lower again: the previous chop), then take the last moment it was still up at that top
    let i = hist.length - 1;
    let topY = hist[i].y;
    while (i > 0 && hist[i - 1].y < topY + 0.02) topY = Math.min(topY, hist[--i].y);
    let onset = hist[i].t;
    for (let j = i; j < hist.length; j++) if (hist[j].y <= topY + 0.01) onset = hist[j].t;
    return {
      onset,
      drop: now.y - top.y,
      dx: Math.abs(now.x - top.x),
      speed: peakDownSpeed(hist),
      edge: chopFrames / hist.length, // share of frames in chop pose
    };
  }

  /** Pair this frame's hands with existing tracks: nearby first, then lost hands that fell. */
  function assign(seen, t) {
    const options = [];
    seen.forEach((h, di) => {
      for (const tr of tracks) {
        const gap = t - tr.lastT;
        if (gap > cfg.lostGraceMs) continue;
        const dx = h.x - tr.x;
        const dy = h.y - tr.y;
        const dist = Math.hypot(dx, dy);
        const lost = tr.lastT < prevT;
        // nearby: the same hand, preferring a track seen recently over a stale duplicate left behind by a fast move
        if (dist <= cfg.matchDist) options.push({ di, tr, cost: dist + 0.3 * (gap / cfg.lostGraceMs), lost });
        else if (dy >= cfg.minFallMatch && Math.abs(dx) <= (lost ? Math.max(cfg.matchDist, 1.2 * dy) : cfg.matchDist)) {
          // much lower than last seen: the same hand, mid-chop. Either it missed frames, or at a low
          // frame rate a fast chop simply covers that much ground between two frames.
          // ...preferring the track seen most recently: an older one is likely a stale duplicate
          options.push({ di, tr, cost: 1 + dist + gap / cfg.lostGraceMs, lost });
        }
      }
    });
    options.sort((a, b) => a.cost - b.cost);
    const byDet = new Map();
    const used = new Set();
    for (const o of options) {
      if (byDet.has(o.di) || used.has(o.tr)) continue;
      byDet.set(o.di, o);
      used.add(o.tr);
    }
    return seen.map((h, di) => {
      const o = byDet.get(di);
      // gapDrop: how far the hand fell while it was invisible
      if (o) return { tr: o.tr, gapDrop: o.lost ? seen[di].y - o.tr.y : 0, lost: o.lost };
      const tr = newTrack();
      tracks.push(tr);
      return { tr, gapDrop: 0, lost: false };
    });
  }

  /**
   * @param {{side: string, x: number, y: number, edge?: number}[]} seen hands visible this frame
   *   (edge: edgeScore of the hand; omitted = treated as a chop)
   * @param {number} t timestamp in ms
   * @returns {{side: string, x: number, y: number, onset: number}[]} hands whose slash should play a huss
   *   (onset: when that fall began)
   */
  function update(seen, t) {
    tracks = tracks.filter((tr) => tr.hist.length === 0 || t - tr.lastT <= cfg.lostGraceMs);
    const matched = assign(seen, t);
    prevT = t;

    const minDrop = cfg.minDrop / sensitivity;
    const minSpeed = cfg.minSpeed / sensitivity;
    const out = [];

    seen.forEach((h, i) => {
      const { tr: s, gapDrop, lost } = matched[i];
      const edge = h.edge ?? 1;
      // found again higher than it was lost: it rose while unseen, so its history is a finished move, not a fall in progress
      if (lost && h.y < s.y - cfg.risingTol) s.hist = [];
      s.lastT = t;
      s.x = h.x;
      s.y = h.y;
      s.side = h.side;
      s.hist.push({ t, x: h.x, y: h.y, edge, gapDrop });
      while (s.hist.length && t - s.hist[0].t > cfg.windowMs) s.hist.shift();

      const m = s.hist.length >= 2 ? measure(s.hist) : { drop: 0, dx: 0, speed: 0, edge: edge >= cfg.minEdge ? 1 : 0 };
      s.last = { ...m, pose: edge, armed: s.armed, minDrop, minSpeed, minEdge: cfg.minEdge, minChopShare: cfg.minChopShare };

      if (!s.armed) {
        s.troughY = Math.max(s.troughY, h.y);
        const risen = s.troughY - h.y >= cfg.rearmRise;
        const settled = t - s.fireT >= cfg.cooldownMs && m.speed < minSpeed * 0.5;
        if (risen || settled) {
          s.armed = true;
          s.hist = [{ t, x: h.x, y: h.y, edge }];
        }
        return;
      }

      const chop = m.edge >= cfg.minChopShare;
      // the hand vanishing mid-move is itself evidence of speed: it moved too fast for the tracker
      // (only when most of the fall happened unseen, so a slow lowering with a dropped frame doesn't count)
      const blurJump = s.hist.some((p) => p.gapDrop >= minDrop) && m.drop >= minDrop * cfg.blurDropFactor;
      const fast = m.speed >= minSpeed || blurJump;
      // never on the way up: a stale track re-found by a rising hand still holds the old fall in its history
      const rising = s.hist.length >= 2 && h.y < s.hist[s.hist.length - 2].y - cfg.risingTol;
      if (s.hist.length >= 2 && chop && m.drop >= minDrop && fast && m.drop > m.dx && !rising) {
        s.armed = false;
        s.fireT = t;
        s.troughY = h.y;
        s.hist = [{ t, x: h.x, y: h.y, edge }];
        if (t - lastHussT > cfg.pairWindowMs) {
          lastHussT = t;
          out.push({ side: h.side, x: h.x, y: h.y, onset: m.onset });
        }
      }
    });
    return out;
  }

  return {
    update,
    setSensitivity(k) {
      sensitivity = Math.min(2, Math.max(0.25, k));
    },
    getSensitivity: () => sensitivity,
    minEdge: cfg.minEdge,
    /** Live numbers per visible hand for the debug readout. */
    debug: () => Object.fromEntries(tracks.filter((tr) => tr.lastT === prevT).map((tr) => [`${tr.side}#${tr.id}`, tr.last])),
    reset() {
      tracks = [];
      prevT = -Infinity;
      lastHussT = -Infinity;
    },
  };
}
