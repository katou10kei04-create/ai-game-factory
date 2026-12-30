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

CREATE TABLE IF NOT EXISTS leaderboard_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL,
  player_name TEXT NOT NULL,
  score INTEGER NOT NULL,
  cleared INTEGER NOT NULL DEFAULT 0,
  meta_text TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_game_score
  ON leaderboard_scores (game_id, score DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS choice_votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  chosen_side TEXT NOT NULL,
  chosen_tag TEXT NOT NULL,
  rejected_tag TEXT NOT NULL,
  decision_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_choice_votes_game_q
  ON choice_votes (game_id, question_id);

CREATE TABLE IF NOT EXISTS favorite_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  entry_text TEXT NOT NULL,
  category TEXT NOT NULL,
  persona_type TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_favorite_entries_game
  ON favorite_entries (game_id, created_at DESC);

CREATE TABLE IF NOT EXISTS blind_courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  creator_name TEXT NOT NULL,
  rounds_json TEXT NOT NULL,
  play_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS blind_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_key TEXT NOT NULL,
  player_name TEXT NOT NULL,
  picks_json TEXT NOT NULL,
  chaos_score INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_blind_runs_course
  ON blind_runs (course_key, created_at DESC);
