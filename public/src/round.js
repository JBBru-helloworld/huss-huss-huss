// A 30-second round: idle → countdown (3-2-1) → running → done. Pure; the clock is injected.

export function createRound({ now, durationMs = 30000, countdownMs = 3000 }) {
  let state = "idle";
  let t0 = 0;
  let score = 0;

  function tick() {
    const elapsed = now() - t0;
    if (state === "countdown" && elapsed >= countdownMs) state = "running";
    if (state === "running" && elapsed >= countdownMs + durationMs) state = "done";
    const countdown = state === "countdown" ? Math.ceil((countdownMs - elapsed) / 1000) : 0;
    const secondsLeft =
      state === "running" ? Math.ceil((countdownMs + durationMs - elapsed) / 1000) : state === "done" ? 0 : Math.round(durationMs / 1000);
    return { state, secondsLeft, countdown, progress: state === "running" ? (elapsed - countdownMs) / durationMs : state === "done" ? 1 : 0 };
  }

  return {
    get state() { return state; },
    get score() { return score; },
    start() {
      state = "countdown";
      t0 = now();
      score = 0;
    },
    tick,
    addHuss() {
      if (tick().state !== "running") return false;
      score++;
      return true;
    },
    abandon() {
      state = "idle";
      score = 0;
    },
    reset() {
      state = "idle";
      score = 0;
    },
  };
}
