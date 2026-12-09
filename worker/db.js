// All database access. Every query is a prepared statement with bound values: user input is never
// placed into SQL text.

const DAY_MS = 24 * 60 * 60 * 1000;

export async function createRound(db, id, playerId, now) {
  await db.prepare("INSERT INTO rounds (id, player_id, started_at) VALUES (?1, ?2, ?3)").bind(id, playerId, now).run();
}

/** Marks a round used. True only the first time, and only for the player it was issued to. */
export async function useRound(db, id, playerId) {
  const r = await db.prepare("UPDATE rounds SET used = 1 WHERE id = ?1 AND player_id = ?2 AND used = 0").bind(id, playerId).run();
  return r.meta.changes === 1;
}

/** Keeps the best score. The tie-break time only moves when the score improves; name and flag follow the latest post. */
export async function upsertBest(db, playerId, name, country, score, now) {
  await db
    .prepare(
      `INSERT INTO scores (player_id, name, country, score, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(player_id) DO UPDATE SET
         name = excluded.name,
         country = excluded.country,
         updated_at = CASE WHEN excluded.score > scores.score THEN excluded.updated_at ELSE scores.updated_at END,
         score = MAX(scores.score, excluded.score)`,
    )
    .bind(playerId, name, country, score, now)
    .run();
  const row = await db.prepare("SELECT score FROM scores WHERE player_id = ?1").bind(playerId).first();
  return { best: row.score };
}

/** Rank = 1 + entries with a higher score, or the same score reached earlier. */
export async function rankOf(db, playerId) {
  const me = await db.prepare("SELECT name, country, score, updated_at FROM scores WHERE player_id = ?1").bind(playerId).first();
  if (!me) return null;
  const ahead = await db
    .prepare("SELECT COUNT(*) AS n FROM scores WHERE score > ?1 OR (score = ?1 AND updated_at < ?2)")
    .bind(me.score, me.updated_at)
    .first();
  return { rank: ahead.n + 1, name: me.name, country: me.country, score: me.score };
}

export async function top10(db) {
  const { results } = await db
    .prepare("SELECT name, country, score FROM scores ORDER BY score DESC, updated_at ASC LIMIT 10")
    .all();
  return results.map((r, i) => ({ rank: i + 1, name: r.name, country: r.country, score: r.score }));
}

export async function countRoundsSince(db, since) {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM rounds WHERE started_at >= ?1").bind(since).first();
  return row.n;
}

/** Small, bounded cleanup of old tickets so the table never grows. */
export async function pruneRounds(db, now) {
  await db
    .prepare("DELETE FROM rounds WHERE id IN (SELECT id FROM rounds WHERE started_at < ?1 LIMIT 25)")
    .bind(now - DAY_MS)
    .run();
}
