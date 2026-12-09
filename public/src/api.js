// Talks to the leaderboard API. Never throws: every call resolves to data or a plain error.

async function request(path, options = {}) {
  try {
    const res = await fetch(path, {
      ...options,
      headers: { "content-type": "application/json", ...(options.headers ?? {}) },
    });
    let body = null;
    try {
      body = await res.json();
    } catch {}
    return { status: res.status, body };
  } catch {
    return { status: 0, body: null }; // offline or blocked
  }
}

/** A ticket for a new round, or null if the board can't be reached. */
export async function startRound(playerId) {
  const { status, body } = await request("/api/round", { method: "POST", body: JSON.stringify({ playerId }) });
  return status === 200 && typeof body?.ticket === "string" ? body.ticket : null;
}

export async function getBoard(playerId) {
  const { status, body } = await request(`/api/board?me=${encodeURIComponent(playerId)}`);
  return status === 200 && Array.isArray(body?.top) ? body : null;
}

/** Posts a score. A repeat post (double click, retry) counts as success and returns the current rank. */
export async function postScore({ ticket, playerId, name, country, score }) {
  const { status, body } = await request("/api/score", {
    method: "POST",
    body: JSON.stringify({ ticket, playerId, name, country: country || null, score }),
  });
  if (status === 200) return { ok: true, best: body.best, rank: body.rank };
  if (status === 409) {
    const board = await getBoard(playerId);
    return { ok: true, already: true, best: board?.me?.score, rank: board?.me?.rank };
  }
  if (status === 0) return { ok: false, error: "offline" };
  return { ok: false, error: body?.error ?? "server_error", reason: body?.reason };
}
