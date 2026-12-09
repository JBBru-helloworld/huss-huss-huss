// Session reps + best on this device. on("rep"|"best") hooks are the seam for the phase-2 leaderboard.

const KEY = "huss.best";

export function createScore() {
  let reps = 0;
  let best = Number(localStorage.getItem(KEY)) || 0;
  const startBest = best;
  let beaten = false;
  const listeners = { rep: [], best: [] };
  const emit = (name, v) => listeners[name].forEach((fn) => fn(v));

  return {
    get reps() { return reps; },
    get best() { return best; },
    add() {
      reps++;
      emit("rep", reps);
      if (reps > best) {
        const wasFirstBeat = !beaten && startBest > 0;
        beaten = true;
        best = reps;
        try { localStorage.setItem(KEY, String(best)); } catch {}
        emit("best", { best, wasFirstBeat });
      }
      return reps;
    },
    on(name, fn) { listeners[name].push(fn); },
  };
}
