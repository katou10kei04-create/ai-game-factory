CREATE TABLE IF NOT EXISTS game_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  event TEXT NOT NULL,
  phase TEXT,
  score INTEGER,
  duration_ms INTEGER,
  time_bucket TEXT,
  difficulty_stage INTEGER,
  cleared INTEGER,
  retry_count INTEGER,
  payload_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_game_events_game_created
  ON game_events (game_id, created_at);

CREATE INDEX IF NOT EXISTS idx_game_events_event
  ON game_events (game_id, event);
