// One chop, one huss. The hand tracker and the motion sensing often both catch the same chop, a
// few frames apart. Pure (no DOM) so it runs in Node tests and the browser alike.

export const GATE_DEFAULTS = {
  minGapMs: 120, // nothing counts this soon after a huss (matches the tracker's two-hands pair window)
  sameChopMs: 250, // a detection at the same arm this soon after a huss is the same chop (the two detectors land ≤ 185 ms apart,
  // and one detector can fire twice in a chop when the camera repeats a frame)
  otherArmDist: 0.25, // ...unless it's this far away sideways: that's the other arm, a new chop
  pairOnsetMs: 90, // ...but if both arms started falling this close together, they chopped together: one huss
  onsetSlackMs: 30, // how far before the last huss a new chop's fall may seem to begin (at least one frame)
};

/** The most husses a round of roundMs can hold: one at the start, then one every minGapMs. */
export function maxRoundScore(roundMs = 30000, cfg = GATE_DEFAULTS) {
  return Math.ceil(roundMs / cfg.minGapMs);
}

export function createHussGate(config = {}) {
  const cfg = { ...GATE_DEFAULTS, ...config };
  let last = null;
  let why = "";
  let prevFrameT = null;
  let frameMs = 0; // smoothed frame interval

  return {
    /** Call once per camera frame: onsets are only known to about a frame, so the slack follows the frame rate. */
    frame(t) {
      if (prevFrameT !== null) {
        const d = t - prevFrameT;
        if (d > 0 && d < 250) frameMs = frameMs ? frameMs * 0.9 + d * 0.1 : d;
      }
      prevFrameT = t;
    },
    /**
     * @param {number} t ms
     * @param {"tracker"|"motion"} source which detector fired (kept for logs and tests)
     * @param {number|null} x where, in frame units (null = unknown, treated as the same arm)
     * @param {number|null} onset when this chop's fall began, if known (null = unknown: only the gap and same-arm rules apply)
     * @returns {boolean} true if this is a new chop and should huss
     */
    accept(t, source, x = null, onset = null) {
      why = this.check(t, x, onset);
      if (why) return false;
      last = { t, source, x, onset };
      return true;
    },
    /** Why the last detection was turned away ("" if it counted): shown in the debug readout. */
    why: () => why,
    /** The reason a detection would be turned away, or "" if it's a new chop. */
    check(t, x = null, onset = null) {
      if (!last) return "";
      const dt = t - last.t;
      if (dt < cfg.minGapMs) return "gap";
      const slack = Math.max(cfg.onsetSlackMs, frameMs); // onsets are known to about a frame
      const known = onset !== null;
      // a fall that began before the last huss was counted is the chop that huss counted, seen late
      // (a new chop, even by the other arm, starts after it)
      if (known && onset < last.t - slack) return "seen late";
      // the other arm, seen later only because it blurred: its fall began with this one's
      if (known && last.onset !== null && Math.abs(onset - last.onset) < cfg.pairOnsetMs) return "both hands";
      // the same arm again soon after, with a fall that didn't clearly begin after the last huss: same chop
      const sameArm = x === null || last.x === null || Math.abs(x - last.x) < cfg.otherArmDist;
      if (dt < cfg.sameChopMs && sameArm && !(known && onset > last.t + 1.5 * slack)) return "same arm";
      return "";
    },
    reset() {
      last = null;
    },
  };
}
