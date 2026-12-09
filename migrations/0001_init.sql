-- Rounds: single-use tickets. Scores: one best entry per player. No IPs or personal data stored.
CREATE TABLE rounds (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX rounds_started ON rounds(started_at);

CREATE TABLE scores (
  player_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country TEXT,
  score INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX scores_rank ON scores(score DESC, updated_at ASC);
