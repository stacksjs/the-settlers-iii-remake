CREATE TABLE IF NOT EXISTS "highscores" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "user_id" INTEGER NOT NULL,
  "player_name" TEXT NOT NULL,
  "civilization" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "map_name" TEXT NOT NULL,
  "outcome" TEXT NOT NULL DEFAULT 'won',
  "score" INTEGER NOT NULL,
  "settlers" INTEGER NOT NULL DEFAULT 0,
  "buildings" INTEGER NOT NULL DEFAULT 0,
  "territory" INTEGER NOT NULL DEFAULT 0,
  "gold_bars" INTEGER NOT NULL DEFAULT 0,
  "duration_seconds" INTEGER NOT NULL DEFAULT 0,
  "checksum" TEXT NOT NULL DEFAULT '',
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "idx_highscores_mode_score" ON "highscores" ("mode", "score" DESC);
CREATE INDEX IF NOT EXISTS "idx_highscores_civ_score" ON "highscores" ("civilization", "score" DESC);
CREATE INDEX IF NOT EXISTS "idx_highscores_user_checksum" ON "highscores" ("user_id", "checksum", "mode");
