-- Wave T7-T14: Daily 5-Minute Puzzles, Ranked Season Archives, and Workshop Collections & Creator Milestones

CREATE TABLE IF NOT EXISTS "daily_puzzle_runs" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "date_key" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "player_name" TEXT NOT NULL,
  "archetype" TEXT NOT NULL,
  "seed" INTEGER NOT NULL DEFAULT 0,
  "duration_seconds" INTEGER NOT NULL,
  "score" INTEGER NOT NULL DEFAULT 0,
  "medal" TEXT NOT NULL DEFAULT 'bronze',
  "reward_claimed" INTEGER NOT NULL DEFAULT 0,
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_daily_puzzle_user_day" ON "daily_puzzle_runs" ("date_key", "user_id");
CREATE INDEX IF NOT EXISTS "idx_daily_puzzle_board" ON "daily_puzzle_runs" ("date_key", "duration_seconds" ASC, "score" DESC);

CREATE TABLE IF NOT EXISTS "ranked_season_archives" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "season_key" TEXT NOT NULL,
  "season_name" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "final_elo" INTEGER NOT NULL,
  "division_label" TEXT NOT NULL,
  "wins" INTEGER NOT NULL DEFAULT 0,
  "losses" INTEGER NOT NULL DEFAULT 0,
  "archived_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_ranked_season_archive_pair" ON "ranked_season_archives" ("season_key", "user_id");
CREATE INDEX IF NOT EXISTS "idx_ranked_season_archive_user" ON "ranked_season_archives" ("user_id", "id" DESC);

CREATE TABLE IF NOT EXISTS "workshop_collections" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "slug" TEXT NOT NULL UNIQUE,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "filter_tag" TEXT NOT NULL DEFAULT '',
  "filter_players" INTEGER NOT NULL DEFAULT 0,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "workshop_creator_milestones" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "user_id" INTEGER NOT NULL,
  "milestone_key" TEXT NOT NULL,
  "renown_awarded" INTEGER NOT NULL DEFAULT 0,
  "claimed_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_workshop_creator_milestone_pair" ON "workshop_creator_milestones" ("user_id", "milestone_key");
