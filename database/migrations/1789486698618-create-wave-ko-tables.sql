-- Declarative SQL parity migration for Wave K-Q operational & social tables.
CREATE TABLE IF NOT EXISTS "cloud_save_slots" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "user_id" INTEGER NOT NULL,
  "slot" INTEGER NOT NULL,
  "label" TEXT NOT NULL DEFAULT 'Slot',
  "map_name" TEXT NOT NULL DEFAULT 'Settlement',
  "civilization" TEXT NOT NULL DEFAULT 'roman',
  "tick" INTEGER NOT NULL DEFAULT 0,
  "payload" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("user_id", "slot")
);

CREATE TABLE IF NOT EXISTS "workshop_map_votes" (
  "map_id" INTEGER NOT NULL,
  "user_id" INTEGER NOT NULL,
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("map_id", "user_id")
);

CREATE TABLE IF NOT EXISTS "workshop_comments" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "map_id" INTEGER NOT NULL,
  "user_id" INTEGER NOT NULL,
  "author_name" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "ranked_match_history" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "user_id" INTEGER NOT NULL,
  "opponent_user_id" INTEGER NOT NULL DEFAULT 0,
  "opponent_name" TEXT NOT NULL DEFAULT 'Rival',
  "outcome" TEXT NOT NULL,
  "elo_before" INTEGER NOT NULL DEFAULT 1200,
  "elo_after" INTEGER NOT NULL DEFAULT 1200,
  "delta" INTEGER NOT NULL DEFAULT 0,
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "match_settlements" (
  "match_id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL,
  "settled_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "mp_daily_bot_crates" (
  "user_id" INTEGER NOT NULL,
  "date_key" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("user_id", "date_key")
);

CREATE TABLE IF NOT EXISTS "daily_podium_settlements" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "date_key" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "rank" INTEGER NOT NULL,
  "renown_awarded" INTEGER NOT NULL,
  "settled_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "season_era_archives" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "user_id" INTEGER NOT NULL,
  "season_key" TEXT NOT NULL,
  "era_name" TEXT NOT NULL,
  "final_tier" INTEGER NOT NULL DEFAULT 0,
  "final_renown" INTEGER NOT NULL DEFAULT 0,
  "peak_streak" INTEGER NOT NULL DEFAULT 0,
  "trophy_label" TEXT NOT NULL DEFAULT '',
  "archived_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "retention_funnel_events" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "user_id" INTEGER NOT NULL,
  "milestone" TEXT NOT NULL,
  "meta_json" TEXT NOT NULL DEFAULT '{}',
  "occurred_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "guild_diplomacies" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "guild_a" TEXT NOT NULL,
  "guild_b" TEXT NOT NULL,
  "stance" TEXT NOT NULL DEFAULT 'neutral',
  "pending_from_guild" TEXT NOT NULL DEFAULT '',
  "accepted_at" TEXT NOT NULL DEFAULT '',
  "updated_by_user_id" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "guild_memberships" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "guild_tag" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'member',
  "joined_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("guild_tag", "user_id")
);

CREATE TABLE IF NOT EXISTS "guild_messages" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "guild_tag" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL DEFAULT 0,
  "author_name" TEXT NOT NULL DEFAULT 'Royal Herald',
  "kind" TEXT NOT NULL DEFAULT 'chat',
  "body" TEXT NOT NULL,
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "guild_war_settlements" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "week_key" TEXT NOT NULL,
  "guild_tag" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "rank" INTEGER NOT NULL DEFAULT 0,
  "settled_at" TEXT NOT NULL,
  UNIQUE("week_key", "user_id")
);

CREATE TABLE IF NOT EXISTS "live_siege_sessions" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "token" TEXT NOT NULL UNIQUE,
  "user_id" INTEGER NOT NULL,
  "kingdom_id" INTEGER NOT NULL,
  "target_type" TEXT NOT NULL,
  "target_id" INTEGER NOT NULL,
  "seed" INTEGER NOT NULL,
  "started_at" TEXT NOT NULL,
  "expires_at" TEXT NOT NULL,
  "consumed_at" TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS "community_tournaments" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "host_user_id" INTEGER NOT NULL,
  "host_name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "bracket_json" TEXT NOT NULL DEFAULT '{}',
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "spotlight_user_plays" (
  "date_key" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "played_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("date_key", "user_id")
);
